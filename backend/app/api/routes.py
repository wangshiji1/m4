from fastapi import APIRouter, HTTPException, BackgroundTasks, Query
from fastapi.responses import FileResponse
from typing import List, Optional, Dict, Any
from datetime import datetime
import json
import logging
from pathlib import Path
import asyncio
import numpy as np

from ..models import (
    SimulationConfig,
    SimulationResult,
    ProcessedData,
    VisualizationData,
    ConfigTemplate,
    BoundaryCondition,
    FluidParams,
    SimulationCompareRequest,
    SimulationComparison,
    FieldDifference,
    ExportRequest,
    ParameterScanRequest,
    ParameterScanResult
)
from ..simulation import create_solver
from ..processing import (
    process_simulation_data,
    create_visualization_package,
    load_simulation_data,
    save_processed_data
)
from ..utils import get_data_dir, get_config_dir, generate_id, ensure_directories

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1", tags=["simulation"])

ensure_directories()

_active_simulations: Dict[str, Dict[str, Any]] = {}
_simulation_results: Dict[str, SimulationResult] = {}
_config_templates: Dict[str, ConfigTemplate] = {}


@router.get("/", response_model=Dict[str, str])
async def root():
    return {
        "name": "Fluid Dynamics FEM Simulation API",
        "version": "1.0.0",
        "status": "running"
    }


@router.post("/simulations", response_model=SimulationResult, status_code=201)
async def create_simulation(config: SimulationConfig, background_tasks: BackgroundTasks):
    simulation_id = generate_id("sim")
    created_at = datetime.now().isoformat()

    data_dir = get_data_dir() / simulation_id
    data_dir.mkdir(parents=True, exist_ok=True)

    config_path = data_dir / "config.json"
    with open(config_path, "w") as f:
        json.dump(config.model_dump(), f, indent=2)

    result = SimulationResult(
        simulation_id=simulation_id,
        config=config,
        timesteps=[],
        data_path=str(data_dir),
        status="created",
        created_at=created_at
    )

    _simulation_results[simulation_id] = result

    background_tasks.add_task(run_simulation_task, simulation_id, config)

    return result


async def run_simulation_task(simulation_id: str, config: SimulationConfig):
    try:
        _simulation_results[simulation_id].status = "running"
        _active_simulations[simulation_id] = {
            "config": config,
            "start_time": datetime.now()
        }

        solver = create_solver(config)
        solver.initialize()
        solver.apply_boundary_conditions()

        data_dir = get_data_dir() / simulation_id
        raw_data_dir = data_dir / "raw"
        processed_data_dir = data_dir / "processed"

        timesteps = []
        solver_cfg = config.solver_config
        dt = solver_cfg.time_step
        total_time = solver_cfg.total_time
        max_iter = solver_cfg.max_iterations
        save_interval = max(1, max_iter // 20)

        iteration = 0
        consecutive_failures = 0
        max_consecutive_failures = 20
        saved_this_interval = False

        while solver.current_time < total_time and iteration < max_iter:
            await asyncio.sleep(0.001)

            converged = solver.solve_step(dt)

            if not converged:
                consecutive_failures += 1
                if consecutive_failures >= max_consecutive_failures:
                    logger.warning(f"Convergence failed {max_consecutive_failures} times consecutively, "
                                  f"reducing timestep from {dt} to {dt * 0.5}")
                    dt = max(dt * 0.5, 1e-8)
                    consecutive_failures = 0
                    if dt < 1e-7:
                        logger.error("Timestep too small, cannot continue")
                        _simulation_results[simulation_id].status = "partial"
                        _simulation_results[simulation_id].error_message = (
                            f"Simulation stopped early due to severe convergence issues. "
                            f"Completed {len(timesteps)} timesteps of {int(total_time / solver_cfg.time_step)}."
                        )
                        break
                continue
            else:
                consecutive_failures = 0

            solver.current_time += dt
            timesteps.append(solver.current_time)

            if iteration % save_interval == 0 or iteration == max_iter - 1:
                try:
                    solver.save_results(raw_data_dir)

                    results = solver.get_results()
                    processed = process_simulation_data(
                        results,
                        config.processing_config,
                        simulation_id,
                        solver.current_time
                    )
                    save_processed_data(processed, processed_data_dir)
                    saved_this_interval = True
                except Exception as save_error:
                    logger.warning(f"Failed to save results at iteration {iteration}: {save_error}")
                    saved_this_interval = False

            if solver.current_time >= total_time:
                break

            current_dt = dt
            max_dt = solver_cfg.time_step * 2
            if hasattr(solver, 'compute_stable_timestep') and current_dt < max_dt:
                try:
                    adaptive_dt = solver.compute_stable_timestep(current_dt)
                    if adaptive_dt > current_dt * 1.5:
                        dt = min(current_dt * 1.05, max_dt)
                        logger.debug(f"Increasing timestep to {dt:.6f}s")
                except Exception:
                    pass

            iteration += 1

        if _simulation_results[simulation_id].status != "partial":
            try:
                solver.save_results(raw_data_dir)

                final_results = solver.get_results()
                processed = process_simulation_data(
                    final_results,
                    config.processing_config,
                    simulation_id,
                    solver.current_time
                )
                save_processed_data(processed, processed_data_dir)

                _simulation_results[simulation_id].timesteps = timesteps
                _simulation_results[simulation_id].status = "completed"
                _simulation_results[simulation_id].completed_at = datetime.now().isoformat()

                logger.info(f"Simulation {simulation_id} completed successfully, "
                           f"{len(timesteps)} timesteps saved")
            except Exception as final_save_error:
                logger.error(f"Failed to save final results: {final_save_error}")
                if timesteps:
                    _simulation_results[simulation_id].timesteps = timesteps
                    _simulation_results[simulation_id].status = "partial"
                    _simulation_results[simulation_id].error_message = "Partial results available"

        if simulation_id in _active_simulations:
            del _active_simulations[simulation_id]

    except Exception as e:
        logger.error(f"Simulation {simulation_id} failed: {e}", exc_info=True)
        _simulation_results[simulation_id].status = "failed"
        _simulation_results[simulation_id].error_message = (
            f"Simulation error: {str(e)}. "
            f"Please try reducing the time step or increasing solver tolerance."
        )
        if simulation_id in _active_simulations:
            del _active_simulations[simulation_id]


@router.get("/simulations", response_model=List[SimulationResult])
async def list_simulations(status: Optional[str] = None):
    results = list(_simulation_results.values())
    if status:
        results = [r for r in results if r.status == status]
    return results


@router.get("/simulations/{simulation_id}", response_model=SimulationResult)
async def get_simulation(simulation_id: str):
    if simulation_id not in _simulation_results:
        raise HTTPException(status_code=404, detail="Simulation not found")
    return _simulation_results[simulation_id]


@router.get("/simulations/{simulation_id}/status", response_model=Dict[str, Any])
async def get_simulation_status(simulation_id: str):
    if simulation_id not in _simulation_results:
        raise HTTPException(status_code=404, detail="Simulation not found")

    result = _simulation_results[simulation_id]
    return {
        "simulation_id": simulation_id,
        "status": result.status,
        "progress": len(result.timesteps),
        "total_timesteps": int(result.config.solver_config.total_time / result.config.solver_config.time_step),
        "current_time": result.timesteps[-1] if result.timesteps else 0.0,
        "error_message": result.error_message
    }


@router.get("/simulations/{simulation_id}/data/{timestep}", response_model=ProcessedData)
async def get_simulation_data(simulation_id: str, timestep: float):
    if simulation_id not in _simulation_results:
        raise HTTPException(status_code=404, detail="Simulation not found")

    result = _simulation_results[simulation_id]
    if result.status != "completed":
        raise HTTPException(status_code=400, detail="Simulation not completed")

    data_dir = get_data_dir() / simulation_id / "processed"
    timestep_str = f"{timestep:.6f}".replace(".", "_")

    json_file = data_dir / f"processed_{timestep_str}.json"
    npz_file = data_dir / f"processed_{timestep_str}.npz"

    if not json_file.exists():
        raise HTTPException(status_code=404, detail=f"Timestep {timestep} not found")

    try:
        data = np.load(npz_file)
        return ProcessedData(
            simulation_id=simulation_id,
            timestep=timestep,
            downsample_factor=result.config.processing_config.downsample_factor,
            points=data["points"].tolist(),
            velocity=data["velocity"].tolist(),
            pressure=data["pressure"].tolist(),
            vorticity=data["vorticity"].tolist() if "vorticity" in data else None
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error loading data: {e}")


@router.get("/simulations/{simulation_id}/visualization", response_model=VisualizationData)
async def get_visualization_data(simulation_id: str):
    if simulation_id not in _simulation_results:
        raise HTTPException(status_code=404, detail="Simulation not found")

    result = _simulation_results[simulation_id]
    if result.status != "completed":
        raise HTTPException(status_code=400, detail="Simulation not completed")

    data_dir = get_data_dir() / simulation_id / "raw"
    npz_files = sorted(data_dir.glob("timestep_*.npz"))

    if not npz_files:
        raise HTTPException(status_code=404, detail="No simulation data found")

    all_timestep_data = []
    for npz_file in npz_files[:20]:
        try:
            timestep_str = npz_file.stem.replace("timestep_", "").replace("_", ".")
            timestep = float(timestep_str)
            data = dict(np.load(npz_file))
            all_timestep_data.append({"timestep": timestep, "data": data})
        except Exception as e:
            logger.warning(f"Error loading {npz_file}: {e}")
            continue

    if not all_timestep_data:
        raise HTTPException(status_code=500, detail="Failed to load any timestep data")

    vis_data = create_visualization_package(
        all_timestep_data,
        result.config.processing_config,
        simulation_id
    )

    return vis_data


@router.delete("/simulations/{simulation_id}")
async def delete_simulation(simulation_id: str):
    if simulation_id not in _simulation_results:
        raise HTTPException(status_code=404, detail="Simulation not found")

    del _simulation_results[simulation_id]

    data_dir = get_data_dir() / simulation_id
    if data_dir.exists():
        import shutil
        shutil.rmtree(data_dir)

    return {"message": f"Simulation {simulation_id} deleted"}


@router.post("/templates", response_model=ConfigTemplate, status_code=201)
async def create_template(name: str, description: str, config: SimulationConfig,
                          category: str = "default"):
    template_id = generate_id("tpl")
    created_at = datetime.now().isoformat()

    template = ConfigTemplate(
        template_id=template_id,
        name=name,
        description=description,
        config=config,
        created_at=created_at,
        category=category
    )

    _config_templates[template_id] = template

    config_dir = get_config_dir()
    config_dir.mkdir(parents=True, exist_ok=True)
    with open(config_dir / f"{template_id}.json", "w") as f:
        json.dump(template.model_dump(), f, indent=2)

    return template


@router.get("/templates", response_model=List[ConfigTemplate])
async def list_templates(category: Optional[str] = None):
    templates = list(_config_templates.values())
    if category:
        templates = [t for t in templates if t.category == category]

    if not templates:
        default_templates = create_default_templates()
        for tpl in default_templates:
            if tpl.template_id not in _config_templates:
                _config_templates[tpl.template_id] = tpl
        templates = list(_config_templates.values())
        if category:
            templates = [t for t in templates if t.category == category]

    return templates


@router.get("/templates/{template_id}", response_model=ConfigTemplate)
async def get_template(template_id: str):
    if template_id not in _config_templates:
        raise HTTPException(status_code=404, detail="Template not found")
    return _config_templates[template_id]


@router.delete("/templates/{template_id}")
async def delete_template(template_id: str):
    if template_id not in _config_templates:
        raise HTTPException(status_code=404, detail="Template not found")

    del _config_templates[template_id]

    config_file = get_config_dir() / f"{template_id}.json"
    if config_file.exists():
        config_file.unlink()

    return {"message": f"Template {template_id} deleted"}


@router.get("/boundary-conditions/types")
async def get_boundary_condition_types():
    return {
        "types": [
            {"id": "dirichlet", "name": "Dirichlet", "description": "固定值边界条件"},
            {"id": "neumann", "name": "Neumann", "description": "梯度边界条件"},
            {"id": "periodic", "name": "Periodic", "description": "周期性边界条件"},
            {"id": "no_slip", "name": "No Slip", "description": "无滑移壁面条件"},
            {"id": "inflow", "name": "Inflow", "description": "入口边界条件"},
            {"id": "outflow", "name": "Outflow", "description": "出口边界条件"}
        ],
        "boundaries": [
            {"id": "x_min", "name": "X Min (Left)", "description": "X轴最小面"},
            {"id": "x_max", "name": "X Max (Right)", "description": "X轴最大面"},
            {"id": "y_min", "name": "Y Min (Bottom)", "description": "Y轴最小面"},
            {"id": "y_max", "name": "Y Max (Top)", "description": "Y轴最大面"},
            {"id": "z_min", "name": "Z Min (Front)", "description": "Z轴最小面"},
            {"id": "z_max", "name": "Z Max (Back)", "description": "Z轴最大面"}
        ]
    }


@router.get("/solvers/types")
async def get_solver_types():
    return {
        "solvers": [
            {
                "id": "fdm",
                "name": "Finite Difference Method (FDM)",
                "description": "基于有限差分法的投影法求解器，适用于结构化网格",
                "features": ["Chorin投影法", "MacCormack格式", "稳定性好"]
            },
            {
                "id": "fenics",
                "name": "FEniCS (FEM)",
                "description": "基于FEniCS的有限元求解器，支持非结构化网格",
                "features": ["Galerkin有限元", "P2-P1元", "自适应网格"]
            },
            {
                "id": "chorin",
                "name": "Chorin Projection",
                "description": "经典Chorin投影法，分步求解速度和压力",
                "features": ["二阶精度", "无散速度场", "计算高效"]
            }
        ]
    }


def create_default_templates() -> List[ConfigTemplate]:
    templates = []

    lid_driven_cavity = SimulationConfig(
        name="lid_driven_cavity",
        description="经典方腔驱动流算例",
        fluid_params=FluidParams(
            density=1000.0,
            viscosity=1e-3,
            initial_velocity=[0.0, 0.0, 0.0],
            initial_pressure=101325.0
        ),
        boundary_conditions=[
            BoundaryCondition(
                name="lid",
                type="inflow",
                boundary="y_max",
                velocity=[1.0, 0.0, 0.0]
            ),
            BoundaryCondition(
                name="bottom_wall",
                type="no_slip",
                boundary="y_min"
            ),
            BoundaryCondition(
                name="left_wall",
                type="no_slip",
                boundary="x_min"
            ),
            BoundaryCondition(
                name="right_wall",
                type="no_slip",
                boundary="x_max"
            )
        ]
    )

    templates.append(ConfigTemplate(
        template_id="tpl_lid_driven_cavity",
        name="方腔驱动流",
        description="经典的方腔驱动流基准算例，顶部壁面以恒定速度移动",
        config=lid_driven_cavity,
        created_at=datetime.now().isoformat(),
        category="benchmark"
    ))

    channel_flow = SimulationConfig(
        name="channel_flow",
        description="二维平板通道流",
        fluid_params=FluidParams(
            density=1.225,
            viscosity=1.81e-5,
            initial_velocity=[0.0, 0.0, 0.0],
            initial_pressure=101325.0
        ),
        boundary_conditions=[
            BoundaryCondition(
                name="inlet",
                type="inflow",
                boundary="x_min",
                velocity=[0.1, 0.0, 0.0]
            ),
            BoundaryCondition(
                name="outlet",
                type="outflow",
                boundary="x_max"
            ),
            BoundaryCondition(
                name="bottom_wall",
                type="no_slip",
                boundary="y_min"
            ),
            BoundaryCondition(
                name="top_wall",
                type="no_slip",
                boundary="y_max"
            )
        ]
    )

    templates.append(ConfigTemplate(
        template_id="tpl_channel_flow",
        name="平板通道流",
        description="流体在两个平行平板之间的流动",
        config=channel_flow,
        created_at=datetime.now().isoformat(),
        category="benchmark"
    ))

    backward_step = SimulationConfig(
        name="backward_facing_step",
        description="后台阶流动",
        fluid_params=FluidParams(
            density=1000.0,
            viscosity=1e-3,
            initial_velocity=[0.0, 0.0, 0.0],
            initial_pressure=101325.0
        ),
        solver_config=lid_driven_cavity.solver_config.model_copy(update={"time_step": 0.0005})
    )

    templates.append(ConfigTemplate(
        template_id="tpl_backward_step",
        name="后台阶流动",
        description="经典的分离再附流动算例",
        config=backward_step,
        created_at=datetime.now().isoformat(),
        category="benchmark"
    ))

    return templates


_active_scans: Dict[str, ParameterScanResult] = {}


@router.post("/simulations/compare", response_model=SimulationComparison)
async def compare_simulations(request: SimulationCompareRequest):
    sim1 = _simulation_results.get(request.simulation_id_1)
    sim2 = _simulation_results.get(request.simulation_id_2)

    if not sim1 or not sim2:
        raise HTTPException(status_code=404, detail="One or both simulations not found")

    if sim1.status not in ["completed", "partial"] or sim2.status not in ["completed", "partial"]:
        raise HTTPException(status_code=400, detail="Both simulations must be completed or partially completed")

    try:
        data_dir1 = get_data_dir() / request.simulation_id_1 / "processed"
        data_dir2 = get_data_dir() / request.simulation_id_2 / "processed"

        vis_file1 = data_dir1 / "visualization.json"
        vis_file2 = data_dir2 / "visualization.json"

        if not vis_file1.exists() or not vis_file2.exists():
            raise HTTPException(status_code=404, detail="Visualization data not found")

        with open(vis_file1, "r") as f:
            vis_data1 = json.load(f)
        with open(vis_file2, "r") as f:
            vis_data2 = json.load(f)

        field_differences = []
        timestep_idx = min(len(vis_data1.get("timesteps", [])), len(vis_data2.get("timesteps", []))) - 1
        if timestep_idx < 0:
            timestep_idx = 0

        for field_name in request.compare_fields:
            field1 = vis_data1.get("fields", {}).get(field_name)
            field2 = vis_data2.get("fields", {}).get(field_name)

            if not field1 or not field2:
                continue

            data1 = np.array(field1.get("data", [[]])[timestep_idx] if field1.get("data") else [])
            data2 = np.array(field2.get("data", [[]])[timestep_idx] if field2.get("data") else [])

            if data1.size == 0 or data2.size == 0:
                continue

            if data1.shape != data2.shape:
                min_shape = tuple(min(s1, s2) for s1, s2 in zip(data1.shape, data2.shape))
                slices = tuple(slice(0, s) for s in min_shape)
                data1 = data1[slices]
                data2 = data2[slices]

            diff = data1 - data2
            abs_diff = np.abs(diff)
            rms_diff = np.sqrt(np.mean(diff ** 2))
            denom = np.abs(data2).mean() + 1e-10
            rel_error = float(np.mean(np.abs(diff)) / denom * 100)

            field_differences.append(FieldDifference(
                field_name=field_name,
                min_diff=float(abs_diff.min()),
                max_diff=float(abs_diff.max()),
                mean_diff=float(abs_diff.mean()),
                rms_diff=float(rms_diff),
                relative_error=rel_error,
                shape=list(data1.shape)
            ))

        summary = {
            "simulation_1": {
                "name": sim1.config.name,
                "density": sim1.config.fluid_params.density,
                "viscosity": sim1.config.fluid_params.viscosity
            },
            "simulation_2": {
                "name": sim2.config.name,
                "density": sim2.config.fluid_params.density,
                "viscosity": sim2.config.fluid_params.viscosity
            },
            "grid_size": field_differences[0].shape if field_differences else [],
            "total_fields_compared": len(field_differences)
        }

        return SimulationComparison(
            simulation_id_1=request.simulation_id_1,
            simulation_id_2=request.simulation_id_2,
            compared_at=datetime.now().isoformat(),
            timestep=vis_data1.get("timesteps", [0])[timestep_idx],
            field_differences=field_differences,
            summary=summary
        )

    except Exception as e:
        logger.error(f"Comparison failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Comparison failed: {str(e)}")


@router.post("/simulations/{simulation_id}/export")
async def export_simulation(simulation_id: str, request: ExportRequest):
    sim = _simulation_results.get(simulation_id)
    if not sim:
        raise HTTPException(status_code=404, detail="Simulation not found")

    if sim.status not in ["completed", "partial"]:
        raise HTTPException(status_code=400, detail="Simulation must be completed or partially completed")

    try:
        data_dir = get_data_dir() / simulation_id / "processed"
        vis_file = data_dir / "visualization.json"

        if not vis_file.exists():
            raise HTTPException(status_code=404, detail="Visualization data not found")

        with open(vis_file, "r") as f:
            vis_data = json.load(f)

        export_dir = data_dir / "exports"
        export_dir.mkdir(parents=True, exist_ok=True)

        timesteps = vis_data.get("timesteps", [])
        timestep_range = request.timestep_range or [0, len(timesteps) - 1]

        if request.export_format == "vtk":
            vtk_content = generate_vtk_export(vis_data, request.include_fields, timestep_range)
            export_path = export_dir / f"{simulation_id}_export.vtk"
            with open(export_path, "w") as f:
                f.write(vtk_content)

        elif request.export_format == "npz":
            export_data = {}
            for field_name in request.include_fields:
                field = vis_data.get("fields", {}).get(field_name)
                if field and field.get("data"):
                    for t in range(timestep_range[0], min(timestep_range[1] + 1, len(field["data"]))):
                        export_data[f"{field_name}_t{t}"] = np.array(field["data"][t])

            export_path = export_dir / f"{simulation_id}_export.npz"
            np.savez(export_path, **export_data)

        else:
            export_path = export_dir / f"{simulation_id}_export.json"
            with open(export_path, "w") as f:
                json.dump(vis_data, f, indent=2)

        return FileResponse(
            str(export_path),
            filename=export_path.name,
            media_type="application/octet-stream"
        )

    except Exception as e:
        logger.error(f"Export failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=f"Export failed: {str(e)}")


def generate_vtk_export(vis_data: Dict, fields: List[str], timestep_range: List[int]) -> str:
    coordinates = vis_data.get("fields", {}).get("coordinates", {}).get("data", [[[]]])[0]
    if not coordinates:
        return ""

    coords = np.array(coordinates)
    nx, ny, nz = coords.shape[1], coords.shape[2], coords.shape[3]
    num_points = nx * ny * nz

    vtk_lines = []
    vtk_lines.append("# vtk DataFile Version 3.0")
    vtk_lines.append("Fluid Dynamics Simulation Export")
    vtk_lines.append("ASCII")
    vtk_lines.append("DATASET STRUCTURED_POINTS")
    vtk_lines.append(f"DIMENSIONS {nx} {ny} {nz}")
    vtk_lines.append(f"ORIGIN {coords[0,0,0,0]:.6f} {coords[1,0,0,0]:.6f} {coords[2,0,0,0]:.6f}")

    spacing = [
        coords[0,1,0,0] - coords[0,0,0,0] if nx > 1 else 1.0,
        coords[1,0,1,0] - coords[1,0,0,0] if ny > 1 else 1.0,
        coords[2,0,0,1] - coords[2,0,0,0] if nz > 1 else 1.0
    ]
    vtk_lines.append(f"SPACING {spacing[0]:.6f} {spacing[1]:.6f} {spacing[2]:.6f}")
    vtk_lines.append(f"POINT_DATA {num_points}")

    timestep_idx = min(timestep_range[1], len(vis_data.get("timesteps", [])) - 1)
    if timestep_idx < 0:
        timestep_idx = 0

    for field_name in fields:
        field = vis_data.get("fields", {}).get(field_name)
        if not field or not field.get("data"):
            continue

        field_data = np.array(field["data"][timestep_idx])
        field_type = field.get("type", "scalar")

        if field_type == "vector" and field_data.shape[0] == 3:
            vtk_lines.append(f"VECTORS {field_name} float")
            for k in range(nz):
                for j in range(ny):
                    for i in range(nx):
                        vtk_lines.append(
                            f"{field_data[0,i,j,k]:.6f} {field_data[1,i,j,k]:.6f} {field_data[2,i,j,k]:.6f}"
                        )
        else:
            vtk_lines.append(f"SCALARS {field_name} float 1")
            vtk_lines.append(f"LOOKUP_TABLE default")
            if field_data.ndim == 3:
                for k in range(nz):
                    for j in range(ny):
                        for i in range(nx):
                            vtk_lines.append(f"{field_data[i,j,k]:.6f}")
            elif field_data.ndim == 4 and field_data.shape[0] == 1:
                for k in range(nz):
                    for j in range(ny):
                        for i in range(nx):
                            vtk_lines.append(f"{field_data[0,i,j,k]:.6f}")

    return "\n".join(vtk_lines)


@router.post("/parameter-scans", response_model=ParameterScanResult, status_code=201)
async def create_parameter_scan(request: ParameterScanRequest, background_tasks: BackgroundTasks):
    scan_id = generate_id("scan")

    configs = generate_scan_configs(request.base_config, request.scan_parameters)

    simulations = []
    for i, config in enumerate(configs):
        config.name = f"{request.base_config.name}_scan_{i}"
        sim_result = SimulationResult(
            simulation_id=generate_id("sim"),
            config=config,
            timesteps=[],
            data_path="",
            status="pending",
            created_at=datetime.now().isoformat()
        )
        simulations.append(sim_result)
        _simulation_results[sim_result.simulation_id] = sim_result

    result = ParameterScanResult(
        scan_id=scan_id,
        base_config_name=request.base_config.name,
        parameters_scanned=[p["name"] for p in request.scan_parameters],
        simulations=simulations,
        results_summary=[],
        sensitivity_analysis={},
        created_at=datetime.now().isoformat(),
        status="created"
    )

    _active_scans[scan_id] = result

    background_tasks.add_task(run_parameter_scan, scan_id, configs, simulations, request.run_parallel)

    return result


def generate_scan_configs(base_config: SimulationConfig, scan_parameters: List[Dict]) -> List[SimulationConfig]:
    configs = [base_config]

    for param in scan_parameters:
        name = param.get("name", "")
        path = param.get("path", "")
        values = param.get("values", [])

        if not path or not values:
            continue

        new_configs = []
        for config in configs:
            for value in values:
                new_config = config.model_copy(deep=True)
                set_nested_attr(new_config, path, value)
                new_configs.append(new_config)

        configs = new_configs if new_configs else configs

    return configs


def set_nested_attr(obj, path: str, value):
    parts = path.split(".")
    current = obj
    for i, part in enumerate(parts[:-1]):
        if hasattr(current, part):
            current = getattr(current, part)
        else:
            return
    if hasattr(current, parts[-1]):
        setattr(current, parts[-1], value)


async def run_parameter_scan(scan_id: str, configs: List[SimulationConfig],
                              simulations: List[SimulationResult], run_parallel: bool):
    try:
        _active_scans[scan_id].status = "running"

        if run_parallel:
            tasks = []
            for sim in simulations:
                data_dir = get_data_dir() / sim.simulation_id
                data_dir.mkdir(parents=True, exist_ok=True)

                config = next((c for c in configs if c.name == sim.config.name), configs[0])
                task = run_single_simulation_async(sim.simulation_id, config)
                tasks.append(task)

            await asyncio.gather(*tasks)
        else:
            for sim in simulations:
                data_dir = get_data_dir() / sim.simulation_id
                data_dir.mkdir(parents=True, exist_ok=True)

                config = next((c for c in configs if c.name == sim.config.name), configs[0])
                await run_single_simulation_async(sim.simulation_id, config)

        results_summary = []
        sensitivity_data = {}

        for sim in simulations:
            sim_data_dir = get_data_dir() / sim.simulation_id / "processed"
            vis_file = sim_data_dir / "visualization.json"

            summary = {
                "simulation_id": sim.simulation_id,
                "config_name": sim.config.name,
                "status": sim.status,
                "parameters": extract_scan_params(sim.config, _active_scans[scan_id].parameters_scanned)
            }

            if vis_file.exists():
                with open(vis_file, "r") as f:
                    vis_data = json.load(f)

                velocity = vis_data.get("fields", {}).get("velocity", {})
                pressure = vis_data.get("fields", {}).get("pressure", {})

                if velocity.get("data"):
                    vel_data = np.array(velocity["data"][-1])
                    speed = np.sqrt(vel_data[0]**2 + vel_data[1]**2 + vel_data[2]**2)
                    summary["max_velocity"] = float(np.max(speed))
                    summary["mean_velocity"] = float(np.mean(speed))

                if pressure.get("data"):
                    press_data = np.array(pressure["data"][-1])
                    summary["max_pressure"] = float(np.max(press_data))
                    summary["min_pressure"] = float(np.min(press_data))
                    summary["pressure_drop"] = float(np.max(press_data) - np.min(press_data))

            results_summary.append(summary)

            for param_name, param_value in summary["parameters"].items():
                if param_name not in sensitivity_data:
                    sensitivity_data[param_name] = {"values": [], "velocities": [], "pressures": []}
                sensitivity_data[param_name]["values"].append(param_value)
                if "mean_velocity" in summary:
                    sensitivity_data[param_name]["velocities"].append(summary["mean_velocity"])
                if "pressure_drop" in summary:
                    sensitivity_data[param_name]["pressures"].append(summary["pressure_drop"])

        sensitivity_analysis = compute_sensitivity(sensitivity_data)

        _active_scans[scan_id].results_summary = results_summary
        _active_scans[scan_id].sensitivity_analysis = sensitivity_analysis
        _active_scans[scan_id].status = "completed"

    except Exception as e:
        logger.error(f"Parameter scan failed: {e}", exc_info=True)
        _active_scans[scan_id].status = "failed"


async def run_single_simulation_async(simulation_id: str, config: SimulationConfig):
    try:
        _simulation_results[simulation_id].status = "running"

        solver = create_solver(config)
        solver.initialize()
        solver.apply_boundary_conditions()

        data_dir = get_data_dir() / simulation_id
        raw_data_dir = data_dir / "raw"
        processed_data_dir = data_dir / "processed"

        timesteps = []
        solver_cfg = config.solver_config
        dt = solver_cfg.time_step
        total_time = solver_cfg.total_time
        max_iter = solver_cfg.max_iterations
        save_interval = max(1, max_iter // 10)

        iteration = 0
        consecutive_failures = 0
        max_consecutive_failures = 20

        while solver.current_time < total_time and iteration < max_iter:
            converged = solver.solve_step(dt)

            if not converged:
                consecutive_failures += 1
                if consecutive_failures >= max_consecutive_failures:
                    dt = max(dt * 0.5, 1e-8)
                    consecutive_failures = 0
                    if dt < 1e-7:
                        _simulation_results[simulation_id].status = "partial"
                        break
                continue
            else:
                consecutive_failures = 0

            solver.current_time += dt
            timesteps.append(solver.current_time)

            if iteration % save_interval == 0:
                try:
                    solver.save_results(raw_data_dir)
                    results = solver.get_results()
                    processed = process_simulation_data(
                        results, config.processing_config,
                        simulation_id, solver.current_time
                    )
                    save_processed_data(processed, processed_data_dir)
                except Exception:
                    pass

            iteration += 1

        if _simulation_results[simulation_id].status != "partial":
            try:
                solver.save_results(raw_data_dir)
                final_results = solver.get_results()
                processed = process_simulation_data(
                    final_results, config.processing_config,
                    simulation_id, solver.current_time
                )
                save_processed_data(processed, processed_data_dir)

                _simulation_results[simulation_id].timesteps = timesteps
                _simulation_results[simulation_id].status = "completed"
                _simulation_results[simulation_id].completed_at = datetime.now().isoformat()
            except Exception:
                if timesteps:
                    _simulation_results[simulation_id].timesteps = timesteps
                    _simulation_results[simulation_id].status = "partial"

    except Exception as e:
        logger.error(f"Simulation {simulation_id} failed: {e}")
        _simulation_results[simulation_id].status = "failed"
        _simulation_results[simulation_id].error_message = str(e)


def extract_scan_params(config: SimulationConfig, param_names: List[str]) -> Dict[str, Any]:
    params = {}
    if "density" in param_names:
        params["density"] = config.fluid_params.density
    if "viscosity" in param_names:
        params["viscosity"] = config.fluid_params.viscosity
    if "time_step" in param_names:
        params["time_step"] = config.solver_config.time_step
    if "resolution" in param_names:
        params["resolution"] = config.mesh_config.resolution
    return params


def compute_sensitivity(sensitivity_data: Dict) -> Dict[str, Any]:
    analysis = {}

    for param_name, data in sensitivity_data.items():
        values = np.array(data["values"])
        velocities = np.array(data["velocities"]) if data["velocities"] else np.array([])
        pressures = np.array(data["pressures"]) if data["pressures"] else np.array([])

        param_analysis = {"parameter": param_name}

        if len(values) > 1 and len(velocities) > 1:
            try:
                if np.std(values) > 1e-10 and np.std(velocities) > 1e-10:
                    corr_vel = np.corrcoef(values, velocities)[0, 1]
                else:
                    corr_vel = 0.0
                param_analysis["velocity_correlation"] = float(corr_vel)
            except Exception:
                param_analysis["velocity_correlation"] = 0.0

        if len(values) > 1 and len(pressures) > 1:
            try:
                if np.std(values) > 1e-10 and np.std(pressures) > 1e-10:
                    corr_press = np.corrcoef(values, pressures)[0, 1]
                else:
                    corr_press = 0.0
                param_analysis["pressure_correlation"] = float(corr_press)
            except Exception:
                param_analysis["pressure_correlation"] = 0.0

        if len(velocities) > 0:
            param_analysis["mean_velocity"] = float(np.mean(velocities))
            param_analysis["std_velocity"] = float(np.std(velocities))
        if len(pressures) > 0:
            param_analysis["mean_pressure_drop"] = float(np.mean(pressures))
            param_analysis["std_pressure_drop"] = float(np.std(pressures))

        analysis[param_name] = param_analysis

    return analysis


@router.get("/parameter-scans/{scan_id}", response_model=ParameterScanResult)
async def get_parameter_scan(scan_id: str):
    if scan_id not in _active_scans:
        raise HTTPException(status_code=404, detail="Parameter scan not found")
    return _active_scans[scan_id]


@router.get("/parameter-scans", response_model=List[ParameterScanResult])
async def list_parameter_scans():
    return list(_active_scans.values())
