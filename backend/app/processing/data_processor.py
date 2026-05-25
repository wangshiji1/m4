import numpy as np
from typing import Dict, Any, List, Optional, Tuple
from pathlib import Path
import json
import logging
from scipy.interpolate import RegularGridInterpolator, NearestNDInterpolator
from scipy.ndimage import map_coordinates

from ..models import DataProcessingConfig, ProcessedData, VisualizationData

logger = logging.getLogger(__name__)


class DataProcessor:
    def __init__(self, config: DataProcessingConfig):
        self.config = config
        self.downsample_factor = config.downsample_factor
        self.interpolation_method = config.interpolation_method
        self.gradient_threshold = 0.1
        self.feature_detection_enabled = True
        self.max_points = 100000

    def compute_gradient_magnitude(self, field: np.ndarray, spacing: np.ndarray) -> np.ndarray:
        dx, dy, dz = spacing
        gradients = np.gradient(field, dx, dy, dz)
        grad_mag = np.sqrt(gradients[0]**2 + gradients[1]**2 + gradients[2]**2)
        return grad_mag

    def detect_feature_regions(self, velocity: np.ndarray, pressure: np.ndarray,
                                spacing: np.ndarray) -> np.ndarray:
        speed = np.sqrt(velocity[0]**2 + velocity[1]**2 + velocity[2]**2)
        speed_grad = self.compute_gradient_magnitude(speed, spacing)
        pressure_grad = self.compute_gradient_magnitude(pressure, spacing)

        dx, dy, dz = spacing
        u, v, w = velocity
        dudy = np.gradient(u, dy, axis=1)
        dudz = np.gradient(u, dz, axis=2)
        dvdx = np.gradient(v, dx, axis=0)
        dvdz = np.gradient(v, dz, axis=2)
        dwdx = np.gradient(w, dx, axis=0)
        dwdy = np.gradient(w, dy, axis=1)

        vorticity_mag = np.sqrt(
            (dwdy - dvdz)**2 + (dudz - dwdx)**2 + (dvdx - dudy)**2
        )

        speed_grad_norm = speed_grad / (np.max(speed_grad) + 1e-10)
        pressure_grad_norm = pressure_grad / (np.max(pressure_grad) + 1e-10)
        vorticity_norm = vorticity_mag / (np.max(vorticity_mag) + 1e-10)

        importance = 0.4 * speed_grad_norm + 0.3 * pressure_grad_norm + 0.3 * vorticity_norm

        return importance

    def compute_adaptive_sampling_mask(self, importance: np.ndarray,
                                         base_factor: int) -> np.ndarray:
        if base_factor <= 1:
            return np.ones_like(importance, dtype=bool)

        shape = importance.shape
        mask = np.zeros(shape, dtype=bool)

        thresholds = np.linspace(0, 1, base_factor)

        for factor in range(1, base_factor + 1):
            if factor == 1:
                threshold = thresholds[-1]
                mask[importance >= threshold] = True
            else:
                stride = factor
                if stride < base_factor:
                    grid_mask = np.zeros(shape, dtype=bool)
                    grid_mask[::stride, ::stride, ::stride] = True
                    low_importance = importance < thresholds[-factor]
                    mask = mask | (grid_mask & low_importance)

        mask[::base_factor, ::base_factor, ::base_factor] = True

        logger.info(f"Adaptive sampling: {np.sum(mask)} points selected out of {mask.size} "
                   f"(ratio: {np.sum(mask)/mask.size:.3f})")

        return mask

    def downsample_adaptive(self, data: np.ndarray, importance: np.ndarray,
                              base_factor: int) -> Tuple[np.ndarray, np.ndarray]:
        mask = self.compute_adaptive_sampling_mask(importance, base_factor)

        if data.ndim == 3:
            return data[mask], mask
        elif data.ndim == 4:
            result = []
            for i in range(data.shape[0]):
                result.append(data[i][mask])
            return np.stack(result, axis=0), mask
        else:
            raise ValueError(f"Unsupported data dimension: {data.ndim}")

    def downsample(self, data: np.ndarray, factor: Optional[int] = None) -> np.ndarray:
        if factor is None:
            factor = self.downsample_factor

        if factor <= 1:
            return data

        if data.ndim == 3:
            kernel_size = factor
            pad_width = ((0, (kernel_size - data.shape[0] % kernel_size) % kernel_size),
                        ((0, (kernel_size - data.shape[1] % kernel_size) % kernel_size)),
                        ((0, (kernel_size - data.shape[2] % kernel_size) % kernel_size)))
            data_padded = np.pad(data, pad_width, mode='edge')

            new_shape = (
                data_padded.shape[0] // kernel_size, kernel_size,
                data_padded.shape[1] // kernel_size, kernel_size,
                data_padded.shape[2] // kernel_size, kernel_size
            )
            data_reshaped = data_padded.reshape(new_shape)
            return np.mean(data_reshaped, axis=(1, 3, 5))
        elif data.ndim == 4:
            result = []
            for i in range(data.shape[0]):
                result.append(self.downsample(data[i], factor))
            return np.stack(result, axis=0)
        else:
            raise ValueError(f"Unsupported data dimension: {data.ndim}")

    def interpolate(self, data: np.ndarray, target_shape: Tuple[int, ...],
                    method: Optional[str] = None) -> np.ndarray:
        if method is None:
            method = self.interpolation_method

        if data.shape == target_shape:
            return data

        original_shape = data.shape
        coords = [np.linspace(0, 1, s) for s in original_shape]
        target_coords = [np.linspace(0, 1, s) for s in target_shape]

        if data.ndim == 3:
            interp = RegularGridInterpolator(
                coords, data, method=method, bounds_error=False, fill_value=0
            )
            grid = np.meshgrid(*target_coords, indexing='ij')
            points = np.stack([g.ravel() for g in grid], axis=-1)
            return interp(points).reshape(target_shape)
        elif data.ndim == 4:
            result = []
            for i in range(data.shape[0]):
                interp = RegularGridInterpolator(
                    coords[1:], data[i], method=method, bounds_error=False, fill_value=0
                )
                grid = np.meshgrid(*target_coords[1:], indexing='ij')
                points = np.stack([g.ravel() for g in grid], axis=-1)
                result.append(interp(points).reshape(target_shape[1:]))
            return np.stack(result, axis=0)
        else:
            raise ValueError(f"Unsupported data dimension: {data.ndim}")

    def process_field(self, field_data: np.ndarray, field_name: str,
                      importance: Optional[np.ndarray] = None) -> Tuple[np.ndarray, Optional[np.ndarray]]:
        logger.info(f"Processing field: {field_name}, original shape: {field_data.shape}")

        if importance is not None and self.feature_detection_enabled:
            downsampled, mask = self.downsample_adaptive(field_data, importance, self.downsample_factor)
            logger.info(f"After adaptive downsampling: {downsampled.shape}")
            return downsampled, mask
        else:
            downsampled = self.downsample(field_data)
            logger.info(f"After uniform downsampling: {downsampled.shape}")
            return downsampled, None

    def interpolate_with_gradient(self, data: np.ndarray, coordinates: np.ndarray,
                                    target_coordinates: np.ndarray,
                                    importance: Optional[np.ndarray] = None) -> np.ndarray:
        if data.ndim == 3:
            data_flat = data.ravel()
        elif data.ndim == 4:
            data_flat = data.reshape(data.shape[0], -1).T
        else:
            raise ValueError(f"Unsupported data dimension: {data.ndim}")

        coords_flat = coordinates.reshape(3, -1).T

        if importance is not None and self.feature_detection_enabled:
            importance_flat = importance.ravel()
            high_importance = importance_flat > self.gradient_threshold

            if np.any(high_importance):
                high_coords = coords_flat[high_importance]
                high_data = data_flat[high_importance] if data.ndim == 3 else data_flat[high_importance]

                if len(high_coords) > 10:
                    try:
                        if data.ndim == 3:
                            high_interp = NearestNDInterpolator(high_coords, high_data)
                            result_high = high_interp(target_coordinates)
                        else:
                            result_high = np.zeros((target_coordinates.shape[0], data.shape[0]))
                            for i in range(data.shape[0]):
                                high_interp = NearestNDInterpolator(high_coords, high_data[:, i])
                                result_high[:, i] = high_interp(target_coordinates)

                        low_coords = coords_flat[~high_importance]
                        low_data = data_flat[~high_importance] if data.ndim == 3 else data_flat[~high_importance]

                        if len(low_coords) > 10:
                            if data.ndim == 3:
                                low_interp = NearestNDInterpolator(low_coords, low_data)
                                result_low = low_interp(target_coordinates)
                            else:
                                result_low = np.zeros((target_coordinates.shape[0], data.shape[0]))
                                for i in range(data.shape[0]):
                                    low_interp = NearestNDInterpolator(low_coords, low_data[:, i])
                                    result_low[:, i] = low_interp(target_coordinates)

                            blend = np.zeros(target_coordinates.shape[0])
                            for i, coord in enumerate(target_coordinates):
                                dist_to_high = np.min(np.linalg.norm(high_coords - coord, axis=1))
                                blend[i] = np.exp(-dist_to_high * 5.0)

                            if data.ndim == 3:
                                result = blend * result_high + (1 - blend) * result_low
                            else:
                                result = (blend[:, np.newaxis] * result_high +
                                         (1 - blend[:, np.newaxis]) * result_low)

                            logger.info(f"Gradient-aware interpolation completed, "
                                       f"{np.sum(high_importance)} high-importance points")
                            return result if data.ndim == 3 else result.T.reshape(data.shape[0], *target_coordinates.shape[:-1])
                    except Exception as e:
                        logger.warning(f"Gradient-aware interpolation failed, falling back: {e}")

        return self.interpolate(data, tuple(target_coordinates.shape[:-1]))

    def compute_derived_quantities(self, velocity: np.ndarray, coordinates: np.ndarray,
                                   spacing: np.ndarray) -> Dict[str, np.ndarray]:
        dx, dy, dz = spacing

        u, v, w = velocity[0], velocity[1], velocity[2]

        dudy = np.gradient(u, dy, axis=1)
        dudz = np.gradient(u, dz, axis=2)
        dvdx = np.gradient(v, dx, axis=0)
        dvdz = np.gradient(v, dz, axis=2)
        dwdx = np.gradient(w, dx, axis=0)
        dwdy = np.gradient(w, dy, axis=1)

        vorticity = np.stack([
            dwdy - dvdz,
            dudz - dwdx,
            dvdx - dudy
        ], axis=0)

        divergence = (
            np.gradient(u, dx, axis=0) +
            np.gradient(v, dy, axis=1) +
            np.gradient(w, dz, axis=2)
        )

        speed = np.sqrt(u**2 + v**2 + w**2)

        vorticity_mag = np.sqrt(
            vorticity[0]**2 + vorticity[1]**2 + vorticity[2]**2
        )

        Q = 0.5 * (divergence**2 - (
            dudy**2 + dudz**2 + dvdx**2 + dvdz**2 + dwdx**2 + dwdy**2
        ))

        return {
            "vorticity": vorticity,
            "vorticity_magnitude": vorticity_mag,
            "divergence": divergence,
            "speed": speed,
            "Q_criterion": Q
        }

    def generate_streamline_seeds(self, bounds: Dict[str, float],
                                  num_seeds: int = 100) -> np.ndarray:
        seeds = np.random.rand(num_seeds, 3)
        seeds[:, 0] = seeds[:, 0] * (bounds["x_max"] - bounds["x_min"]) + bounds["x_min"]
        seeds[:, 1] = seeds[:, 1] * (bounds["y_max"] - bounds["y_min"]) + bounds["y_min"]
        seeds[:, 2] = seeds[:, 2] * (bounds["z_max"] - bounds["z_min"]) + bounds["z_min"]
        return seeds

    def trace_streamline(self, velocity_field: np.ndarray, start_point: np.ndarray,
                          coordinates: np.ndarray, spacing: np.ndarray,
                          max_steps: int = 200, step_size: float = 0.01) -> np.ndarray:
        dx, dy, dz = spacing
        Lx, Ly, Lz = (coordinates[0, -1, 0, 0] - coordinates[0, 0, 0, 0],
                      coordinates[1, 0, -1, 0] - coordinates[1, 0, 0, 0],
                      coordinates[2, 0, 0, -1] - coordinates[2, 0, 0, 0])

        points = [start_point.copy()]
        current = start_point.copy()

        u_interp = RegularGridInterpolator(
            (coordinates[0, :, 0, 0], coordinates[1, 0, :, 0], coordinates[2, 0, 0, :]),
            velocity_field[0], bounds_error=False, fill_value=0
        )
        v_interp = RegularGridInterpolator(
            (coordinates[0, :, 0, 0], coordinates[1, 0, :, 0], coordinates[2, 0, 0, :]),
            velocity_field[1], bounds_error=False, fill_value=0
        )
        w_interp = RegularGridInterpolator(
            (coordinates[0, :, 0, 0], coordinates[1, 0, :, 0], coordinates[2, 0, 0, :]),
            velocity_field[2], bounds_error=False, fill_value=0
        )

        for _ in range(max_steps):
            try:
                u = float(u_interp(current))
                v = float(v_interp(current))
                w = float(w_interp(current))

                speed = np.sqrt(u**2 + v**2 + w**2)
                if speed < 1e-10:
                    break

                dt = step_size / speed
                current = current + np.array([u * dt, v * dt, w * dt])

                if (current[0] < 0 or current[0] >= Lx or
                    current[1] < 0 or current[1] >= Ly or
                    current[2] < 0 or current[2] >= Lz):
                    break

                points.append(current.copy())
            except:
                break

        return np.array(points)

    def to_vis_data(self, simulation_results: Dict[str, np.ndarray],
                     simulation_id: str, timestep: float) -> ProcessedData:
        velocity_raw = simulation_results["velocity"]
        pressure_raw = simulation_results["pressure"]
        spacing = simulation_results.get("spacing", np.array([1, 1, 1]))
        coords_raw = simulation_results["coordinates"]

        importance = None
        if self.feature_detection_enabled:
            try:
                importance = self.detect_feature_regions(velocity_raw, pressure_raw, spacing)
                logger.info(f"Feature detection completed, max importance: {np.max(importance):.4f}")
            except Exception as e:
                logger.warning(f"Feature detection failed: {e}")

        coordinates, mask = self.process_field(coords_raw, "coordinates", importance)
        velocity, _ = self.process_field(velocity_raw, "velocity", importance)
        pressure, _ = self.process_field(pressure_raw, "pressure", importance)

        if mask is not None and importance is not None:
            try:
                importance_downsampled = importance[mask]
            except:
                importance_downsampled = None
        else:
            importance_downsampled = None

        if importance_downsampled is not None and len(importance_downsampled) > self.max_points:
            logger.warning(f"Too many points ({len(importance_downsampled)}), "
                          f"downsampling to {self.max_points}")

            threshold = np.quantile(importance_downsampled, 1 - self.max_points / len(importance_downsampled))
            keep = importance_downsampled >= threshold

            keep[::max(1, len(keep) // self.max_points)] = True

            coordinates = coordinates[:, keep] if coordinates.ndim == 4 else coordinates.reshape(3, -1)[:, keep].reshape(3, -1)
            velocity = velocity[:, keep] if velocity.ndim == 4 else velocity.reshape(3, -1)[:, keep].reshape(3, -1)
            pressure = pressure[keep] if pressure.ndim == 3 else pressure.ravel()[keep]

            spacing_sim = simulation_results.get("spacing", np.array([1, 1, 1]))
            derived = self.compute_derived_quantities(velocity_raw, coords_raw, spacing_sim)
            vorticity, _ = self.process_field(derived["vorticity"], "vorticity", importance)
            vorticity = vorticity[:, keep] if vorticity.ndim == 4 else vorticity.reshape(3, -1)[:, keep].reshape(3, -1)
        else:
            derived = self.compute_derived_quantities(velocity_raw, coords_raw, spacing)
            vorticity, _ = self.process_field(derived["vorticity"], "vorticity", importance)

        coords_flat = coordinates.reshape(3, -1).T.tolist()
        velocity_flat = velocity.reshape(3, -1).T.tolist()
        pressure_flat = pressure.ravel().tolist()
        vorticity_flat = vorticity.reshape(3, -1).T.tolist()

        return ProcessedData(
            simulation_id=simulation_id,
            timestep=timestep,
            downsample_factor=self.downsample_factor,
            points=coords_flat,
            velocity=velocity_flat,
            pressure=pressure_flat,
            vorticity=vorticity_flat
        )

    def create_visualization_package(self, all_timestep_data: List[Dict[str, Any]],
                                      simulation_id: str) -> VisualizationData:
        if not all_timestep_data:
            raise ValueError("No timestep data provided")

        timesteps = [d["timestep"] for d in all_timestep_data]

        coords = all_timestep_data[0]["data"]["coordinates"]
        bounds = {
            "x_min": float(coords[0].min()),
            "x_max": float(coords[0].max()),
            "y_min": float(coords[1].min()),
            "y_max": float(coords[1].max()),
            "z_min": float(coords[2].min()),
            "z_max": float(coords[2].max()),
        }

        velocity_0 = all_timestep_data[0]["data"]["velocity"]
        pressure_0 = all_timestep_data[0]["data"]["pressure"]
        spacing = all_timestep_data[0]["data"].get("spacing", np.array([1, 1, 1]))

        importance = None
        if self.feature_detection_enabled:
            try:
                importance = self.detect_feature_regions(velocity_0, pressure_0, spacing)
            except Exception as e:
                logger.warning(f"Feature detection failed: {e}")

        fields = {}
        field_names = ["velocity", "pressure", "vorticity", "speed", "vorticity_magnitude"]

        for field_name in field_names:
            field_data = []
            for ts_data in all_timestep_data:
                data = ts_data["data"]
                if field_name in data:
                    processed, _ = self.process_field(data[field_name], field_name, importance)
                    field_data.append(processed.tolist())
            if field_data:
                fields[field_name] = {
                    "data": field_data,
                    "shape": list(field_data[0].shape),
                    "type": "vector" if field_name in ["velocity", "vorticity"] else "scalar",
                    "adaptive_sampling": importance is not None
                }

        coords_processed, _ = self.process_field(coords, "coordinates", importance)
        fields["coordinates"] = {
            "data": [coords_processed.tolist()],
            "shape": list(coords_processed.shape),
            "type": "vector"
        }

        if importance is not None:
            importance_processed, _ = self.process_field(importance, "importance", importance)
            fields["importance"] = {
                "data": [importance_processed.tolist()],
                "shape": list(importance_processed.shape),
                "type": "scalar",
                "description": "Feature importance for adaptive sampling"
            }

        metadata = {
            "downsample_factor": self.downsample_factor,
            "interpolation_method": self.interpolation_method,
            "num_timesteps": len(timesteps),
            "grid_size": list(coords_processed.shape[1:]),
            "adaptive_sampling": importance is not None,
            "feature_detection": self.feature_detection_enabled
        }

        return VisualizationData(
            simulation_id=simulation_id,
            timesteps=timesteps,
            bounds=bounds,
            fields=fields,
            metadata=metadata
        )


def process_simulation_data(simulation_results: Dict[str, np.ndarray],
                            config: DataProcessingConfig,
                            simulation_id: str,
                            timestep: float) -> ProcessedData:
    processor = DataProcessor(config)
    return processor.to_vis_data(simulation_results, simulation_id, timestep)


def create_visualization_package(all_timestep_data: List[Dict[str, Any]],
                                 config: DataProcessingConfig,
                                 simulation_id: str) -> VisualizationData:
    processor = DataProcessor(config)
    return processor.create_visualization_package(all_timestep_data, simulation_id)


def load_simulation_data(data_path: Path) -> Dict[str, np.ndarray]:
    if data_path.suffix == ".npz":
        data = np.load(data_path)
        return dict(data)
    elif data_path.suffix == ".vtk" or data_path.suffix == ".vtu":
        try:
            import pyvista as pv
            mesh = pv.read(str(data_path))
            coords = mesh.points.T
            result = {"coordinates": coords}

            for name in mesh.array_names:
                arr = mesh[name]
                if arr.ndim == 2:
                    result[name] = arr.T
                else:
                    result[name] = arr

            return result
        except ImportError:
            logger.warning("PyVista not available, cannot read VTK files")
            return {}
    else:
        raise ValueError(f"Unsupported file format: {data_path.suffix}")


def save_processed_data(processed_data: ProcessedData, output_path: Path) -> None:
    output_path.mkdir(parents=True, exist_ok=True)
    timestep_str = f"{processed_data.timestep:.6f}".replace(".", "_")

    with open(output_path / f"processed_{timestep_str}.json", "w") as f:
        json.dump(processed_data.model_dump(), f, indent=2)

    np.savez(
        output_path / f"processed_{timestep_str}.npz",
        points=np.array(processed_data.points),
        velocity=np.array(processed_data.velocity),
        pressure=np.array(processed_data.pressure),
        vorticity=np.array(processed_data.vorticity) if processed_data.vorticity else None
    )


def generate_isosurfaces(field_data: np.ndarray, coordinates: np.ndarray,
                         levels: List[float]) -> List[Dict[str, Any]]:
    try:
        from skimage.measure import marching_cubes
    except ImportError:
        logger.warning("scikit-image not available, cannot generate isosurfaces")
        return []

    isosurfaces = []
    for level in levels:
        try:
            verts, faces, _, _ = marching_cubes(field_data, level=level)

            coords_transformed = np.zeros_like(verts)
            for i in range(3):
                axis_coords = coordinates[i, :, 0, 0] if i == 0 else \
                              coordinates[i, 0, :, 0] if i == 1 else \
                              coordinates[i, 0, 0, :]
                coords_transformed[:, i] = np.interp(
                    verts[:, i],
                    np.arange(len(axis_coords)),
                    axis_coords
                )

            isosurfaces.append({
                "level": level,
                "vertices": coords_transformed.tolist(),
                "faces": faces.tolist()
            })
        except Exception as e:
            logger.warning(f"Failed to generate isosurface for level {level}: {e}")

    return isosurfaces
