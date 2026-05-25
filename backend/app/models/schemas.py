from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Any
from enum import Enum


class BoundaryType(str, Enum):
    DIRICHLET = "dirichlet"
    NEUMANN = "neumann"
    PERIODIC = "periodic"
    NO_SLIP = "no_slip"
    INFLOW = "inflow"
    OUTFLOW = "outflow"


class BoundaryCondition(BaseModel):
    name: str
    type: BoundaryType
    boundary: str
    value: Optional[float] = 0.0
    velocity: Optional[List[float]] = None


class FluidParams(BaseModel):
    density: float = Field(default=1000.0, ge=0.1, le=10000.0, description="流体密度 (kg/m³)")
    viscosity: float = Field(default=1e-3, ge=1e-6, le=1.0, description="动力粘度 (Pa·s)")
    initial_velocity: List[float] = Field(default=[0.0, 0.0, 0.0], description="初始速度场")
    initial_pressure: float = Field(default=101325.0, description="初始压力 (Pa)")


class MeshConfig(BaseModel):
    resolution: int = Field(default=32, ge=8, le=128, description="网格分辨率")
    domain_size: List[float] = Field(default=[1.0, 1.0, 0.5], description="计算域尺寸 [x, y, z]")
    mesh_type: str = Field(default="structured", description="网格类型: structured/unstructured")


class SolverConfig(BaseModel):
    time_step: float = Field(default=0.001, ge=1e-6, le=0.1, description="时间步长 (s)")
    total_time: float = Field(default=1.0, ge=0.1, le=100.0, description="总仿真时间 (s)")
    max_iterations: int = Field(default=1000, ge=10, le=10000, description="最大迭代次数")
    tolerance: float = Field(default=1e-6, ge=1e-10, le=1e-3, description="收敛容差")
    solver_type: str = Field(default="piso", description="求解器类型: piso/simple/chorin")


class DataProcessingConfig(BaseModel):
    downsample_factor: int = Field(default=2, ge=1, le=8, description="降采样因子")
    interpolation_method: str = Field(default="linear", description="插值方法: linear/nearest/cubic")
    output_format: str = Field(default="json", description="输出格式: json/vtk/npz")


class SimulationConfig(BaseModel):
    name: str = Field(default="default_simulation", description="仿真名称")
    description: Optional[str] = None
    fluid_params: FluidParams = Field(default_factory=FluidParams)
    boundary_conditions: List[BoundaryCondition] = Field(default_factory=list)
    mesh_config: MeshConfig = Field(default_factory=MeshConfig)
    solver_config: SolverConfig = Field(default_factory=SolverConfig)
    processing_config: DataProcessingConfig = Field(default_factory=DataProcessingConfig)


class SimulationResult(BaseModel):
    simulation_id: str
    config: SimulationConfig
    timesteps: List[float]
    data_path: str
    status: str
    error_message: Optional[str] = None
    created_at: str
    completed_at: Optional[str] = None


class ProcessedData(BaseModel):
    simulation_id: str
    timestep: float
    downsample_factor: int
    points: List[List[float]]
    velocity: List[List[float]]
    pressure: List[float]
    vorticity: Optional[List[List[float]]] = None


class VisualizationData(BaseModel):
    simulation_id: str
    timesteps: List[float]
    bounds: Dict[str, float]
    fields: Dict[str, Any]
    metadata: Dict[str, Any]


class ConfigTemplate(BaseModel):
    template_id: str
    name: str
    description: str
    config: SimulationConfig
    created_at: str
    category: str = "default"


class SimulationCompareRequest(BaseModel):
    simulation_id_1: str
    simulation_id_2: str
    compare_fields: List[str] = Field(default=["velocity", "pressure"], description="对比的字段")
    compute_derived: bool = Field(default=True, description="计算派生量差异")


class FieldDifference(BaseModel):
    field_name: str
    min_diff: float
    max_diff: float
    mean_diff: float
    rms_diff: float
    relative_error: float
    shape: List[int]


class SimulationComparison(BaseModel):
    simulation_id_1: str
    simulation_id_2: str
    compared_at: str
    timestep: float
    field_differences: List[FieldDifference]
    summary: Dict[str, Any]


class ExportRequest(BaseModel):
    simulation_id: str
    export_format: str = Field(default="vtk", description="导出格式: vtk/npz/json")
    include_fields: List[str] = Field(default=["velocity", "pressure", "vorticity"], description="导出字段")
    timestep_range: Optional[List[int]] = None


class ParameterScanRequest(BaseModel):
    base_config: SimulationConfig
    scan_parameters: List[Dict[str, Any]] = Field(
        description="扫描参数列表，每个元素包含 name, path, values"
    )
    run_parallel: bool = Field(default=False, description="是否并行执行")


class ParameterScanResult(BaseModel):
    scan_id: str
    base_config_name: str
    parameters_scanned: List[str]
    simulations: List[SimulationResult]
    results_summary: List[Dict[str, Any]]
    sensitivity_analysis: Dict[str, Any]
    created_at: str
    status: str
