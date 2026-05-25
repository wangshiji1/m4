import numpy as np
from typing import Dict, List, Tuple
from pathlib import Path
import json
import logging

from .solver import FluidSolver
from ..models import SimulationConfig, BoundaryCondition

logger = logging.getLogger(__name__)


class NavierStokesFDM(FluidSolver):
    def __init__(self, config: SimulationConfig):
        super().__init__(config)
        self.nx = 0
        self.ny = 0
        self.nz = 0
        self.dx = 0.0
        self.dy = 0.0
        self.dz = 0.0
        self.u = None
        self.v = None
        self.w = None
        self.p = None
        self.u_prev = None
        self.v_prev = None
        self.w_prev = None
        self.p_prev = None
        self.relaxation_factor = 0.3
        self.pressure_relaxation = 0.5
        self.min_dt = 1e-8
        self.max_dt = 0.1
        self.cfl_limit = 0.5
        self.viscous_limit = 0.125

    def initialize(self) -> None:
        mesh_cfg = self.config.mesh_config
        self.nx = mesh_cfg.resolution
        self.ny = mesh_cfg.resolution
        self.nz = max(mesh_cfg.resolution // 2, 4)

        Lx, Ly, Lz = mesh_cfg.domain_size
        self.dx = Lx / (self.nx - 1)
        self.dy = Ly / (self.ny - 1)
        self.dz = Lz / (self.nz - 1)

        self.u = np.zeros((self.nx, self.ny, self.nz))
        self.v = np.zeros((self.nx, self.ny, self.nz))
        self.w = np.zeros((self.nx, self.ny, self.nz))
        self.p = np.ones((self.nx, self.ny, self.nz)) * self.config.fluid_params.initial_pressure

        u0, v0, w0 = self.config.fluid_params.initial_velocity
        self.u[:, :, :] = u0
        self.v[:, :, :] = v0
        self.w[:, :, :] = w0

        self._add_initial_perturbation()

        self.u_prev = self.u.copy()
        self.v_prev = self.v.copy()
        self.w_prev = self.w.copy()
        self.p_prev = self.p.copy()

        self.results["velocity"] = np.stack([self.u, self.v, self.w], axis=0)
        self.results["pressure"] = self.p.copy()
        self.results["coordinates"] = self._get_coordinates()

        logger.info(f"Initialized FDM solver with grid {self.nx}x{self.ny}x{self.nz}")

    def _add_initial_perturbation(self) -> None:
        x = np.linspace(0, 1, self.nx)
        y = np.linspace(0, 1, self.ny)
        z = np.linspace(0, 1, self.nz)
        X, Y, Z = np.meshgrid(x, y, z, indexing='ij')

        perturbation = 0.01 * np.sin(2 * np.pi * X) * np.sin(2 * np.pi * Y) * np.sin(2 * np.pi * Z)
        self.u += perturbation
        self.v += 0.5 * perturbation
        self.w += 0.3 * perturbation

    def _get_coordinates(self) -> np.ndarray:
        Lx, Ly, Lz = self.config.mesh_config.domain_size
        x = np.linspace(0, Lx, self.nx)
        y = np.linspace(0, Ly, self.ny)
        z = np.linspace(0, Lz, self.nz)
        X, Y, Z = np.meshgrid(x, y, z, indexing='ij')
        return np.stack([X, Y, Z], axis=0)

    def compute_stable_timestep(self, current_dt: float) -> float:
        dx, dy, dz = self.dx, self.dy, self.dz
        nu = self.config.fluid_params.viscosity / self.config.fluid_params.density

        max_u = np.max(np.abs(self.u)) if self.u is not None else 1e-10
        max_v = np.max(np.abs(self.v)) if self.v is not None else 1e-10
        max_w = np.max(np.abs(self.w)) if self.w is not None else 1e-10
        max_vel = max(max_u, max_v, max_w, 1e-10)

        dx_min = min(dx, dy, dz)

        dt_conv = self.cfl_limit * dx_min / max_vel

        dt_visc = self.viscous_limit * dx_min**2 / nu

        dt_stable = min(dt_conv, dt_visc)
        dt = min(dt_stable, current_dt * 1.1)
        dt = max(min(dt, self.max_dt), self.min_dt)

        if dt < current_dt * 0.5:
            logger.warning(f"Timestep reduced from {current_dt:.6f} to {dt:.6f}s "
                          f"(CFL: {dt_conv:.6f}, VISC: {dt_visc:.6f})")

        return dt

    def _apply_under_relaxation(self, new_field: np.ndarray, old_field: np.ndarray,
                                factor: float) -> np.ndarray:
        return factor * new_field + (1 - factor) * old_field

    def _solve_pressure_poisson_implicit(self, u_star: np.ndarray, v_star: np.ndarray,
                                          w_star: np.ndarray, dt: float, rho: float,
                                          nu: float) -> np.ndarray:
        dx, dy, dz = self.dx, self.dy, self.dz
        p = self.p.copy()

        div_star = self._compute_divergence(u_star, v_star, w_star)

        beta = 1.0 / (2.0 / dx**2 + 2.0 / dy**2 + 2.0 / dz**2)

        max_iter = 200
        tol = 1e-6
        omega = 1.2

        for iteration in range(max_iter):
            p_old = p.copy()

            p[1:-1, 1:-1, 1:-1] = (
                (dy**2 * dz**2 * (p_old[2:, 1:-1, 1:-1] + p_old[:-2, 1:-1, 1:-1]) +
                 dx**2 * dz**2 * (p_old[1:-1, 2:, 1:-1] + p_old[1:-1, :-2, 1:-1]) +
                 dx**2 * dy**2 * (p_old[1:-1, 1:-1, 2:] + p_old[1:-1, 1:-1, :-2]) -
                 dx**2 * dy**2 * dz**2 * rho / dt * div_star[1:-1, 1:-1, 1:-1]) /
                (2 * (dy**2 * dz**2 + dx**2 * dz**2 + dx**2 * dy**2))
            )

            p[1:-1, 1:-1, 1:-1] = (
                p_old[1:-1, 1:-1, 1:-1] +
                omega * (p[1:-1, 1:-1, 1:-1] - p_old[1:-1, 1:-1, 1:-1])
            )

            p[0, :, :] = p[1, :, :]
            p[-1, :, :] = p[-2, :, :]
            p[:, 0, :] = p[:, 1, :]
            p[:, -1, :] = p[:, -2, :]
            p[:, :, 0] = p[:, :, 1]
            p[:, :, -1] = p[:, :, -2]

            residual = np.max(np.abs(p - p_old))
            if residual < tol:
                logger.debug(f"Pressure Poisson converged in {iteration + 1} iterations, residual: {residual:.6e}")
                break

        return p

    def _compute_diffusion_implicit(self, field: np.ndarray, dt: float, nu: float) -> np.ndarray:
        dx, dy, dz = self.dx, self.dy, self.dz
        result = field.copy()

        max_iter = 50
        tol = 1e-6

        for _ in range(max_iter):
            result_old = result.copy()

            result[1:-1, 1:-1, 1:-1] = (
                field[1:-1, 1:-1, 1:-1] +
                dt * nu * (
                    (result_old[2:, 1:-1, 1:-1] - 2 * result_old[1:-1, 1:-1, 1:-1] + result_old[:-2, 1:-1, 1:-1]) / dx**2 +
                    (result_old[1:-1, 2:, 1:-1] - 2 * result_old[1:-1, 1:-1, 1:-1] + result_old[1:-1, :-2, 1:-1]) / dy**2 +
                    (result_old[1:-1, 1:-1, 2:] - 2 * result_old[1:-1, 1:-1, 1:-1] + result_old[1:-1, 1:-1, :-2]) / dz**2
                )
            )

            if np.max(np.abs(result - result_old)) < tol:
                break

        return result

    def apply_boundary_conditions(self) -> None:
        for bc in self.config.boundary_conditions:
            self._apply_single_bc(bc)

        self._apply_default_bc()

    def _apply_single_bc(self, bc: BoundaryCondition) -> None:
        boundary = bc.boundary.lower()
        value = bc.value if bc.value is not None else 0.0

        if bc.type == "no_slip":
            if "x" in boundary:
                idx = 0 if "min" in boundary else -1
                self.u[idx, :, :] = 0
                self.v[idx, :, :] = 0
                self.w[idx, :, :] = 0
            elif "y" in boundary:
                idx = 0 if "min" in boundary else -1
                self.u[:, idx, :] = 0
                self.v[:, idx, :] = 0
                self.w[:, idx, :] = 0
            elif "z" in boundary:
                idx = 0 if "min" in boundary else -1
                self.u[:, :, idx] = 0
                self.v[:, :, idx] = 0
                self.w[:, :, idx] = 0

        elif bc.type == "inflow" and bc.velocity is not None:
            u_in, v_in, w_in = bc.velocity
            if "x" in boundary:
                idx = 0 if "min" in boundary else -1
                self.u[idx, :, :] = u_in
                self.v[idx, :, :] = v_in
                self.w[idx, :, :] = w_in
            elif "y" in boundary:
                idx = 0 if "min" in boundary else -1
                self.u[:, idx, :] = u_in
                self.v[:, idx, :] = v_in
                self.w[:, idx, :] = w_in
            elif "z" in boundary:
                idx = 0 if "min" in boundary else -1
                self.u[:, :, idx] = u_in
                self.v[:, :, idx] = v_in
                self.w[:, :, idx] = w_in

        elif bc.type == "dirichlet":
            if "pressure" in bc.name.lower():
                if "x" in boundary:
                    idx = 0 if "min" in boundary else -1
                    self.p[idx, :, :] = value
                elif "y" in boundary:
                    idx = 0 if "min" in boundary else -1
                    self.p[:, idx, :] = value
                elif "z" in boundary:
                    idx = 0 if "min" in boundary else -1
                    self.p[:, :, idx] = value

    def _apply_default_bc(self) -> None:
        self.u[0, :, :] = 0
        self.u[-1, :, :] = 0
        self.v[:, 0, :] = 0
        self.v[:, -1, :] = 0
        self.w[:, :, 0] = 0
        self.w[:, :, -1] = 0

        self.u[:, :, 0] = 0
        self.u[:, :, -1] = 0
        self.v[0, :, :] = 0
        self.v[-1, :, :] = 0
        self.w[0, :, :] = 0
        self.w[-1, :, :] = 0

    def solve_step(self, dt: float) -> bool:
        try:
            self.u_prev = self.u.copy()
            self.v_prev = self.v.copy()
            self.w_prev = self.w.copy()
            self.p_prev = self.p.copy()

            rho = self.config.fluid_params.density
            nu = self.config.fluid_params.viscosity / rho

            dt_stable = self.compute_stable_timestep(dt)
            actual_dt = min(dt, dt_stable)

            if nu > 0.01:
                u = self._compute_diffusion_implicit(self.u, actual_dt, nu)
                v = self._compute_diffusion_implicit(self.v, actual_dt, nu)
                w = self._compute_diffusion_implicit(self.w, actual_dt, nu)

                lap_u = self._laplacian(self.u)
                lap_v = self._laplacian(self.v)
                lap_w = self._laplacian(self.w)

                adv_u = self._advection(self.u, self.u, self.v, self.w)
                adv_v = self._advection(self.v, self.u, self.v, self.w)
                adv_w = self._advection(self.w, self.u, self.v, self.w)

                u_star = u + actual_dt * (-adv_u + nu * lap_u)
                v_star = v + actual_dt * (-adv_v + nu * lap_v)
                w_star = w + actual_dt * (-adv_w + nu * lap_w)
            else:
                u_star, v_star, w_star = self._compute_advection_diffusion(actual_dt, nu)

            p_new = self._solve_pressure_poisson_implicit(u_star, v_star, w_star, actual_dt, rho, nu)

            p = self._apply_under_relaxation(p_new, self.p, self.pressure_relaxation)

            u, v, w = self._project_velocity(u_star, v_star, w_star, p, actual_dt, rho)

            u = self._apply_under_relaxation(u, self.u_prev, self.relaxation_factor)
            v = self._apply_under_relaxation(v, self.v_prev, self.relaxation_factor)
            w = self._apply_under_relaxation(w, self.w_prev, self.relaxation_factor)

            max_u = np.max(np.abs(u))
            if not np.isfinite(max_u) or max_u > 1e10:
                logger.error("Solution diverged! Velocity is NaN or infinite")
                self.u = self.u_prev
                self.v = self.v_prev
                self.w = self.w_prev
                self.p = self.p_prev
                return False

            self.u = u
            self.v = v
            self.w = w
            self.p = p

            self.apply_boundary_conditions()

            self.results["velocity_prev"] = np.stack([self.u_prev, self.v_prev, self.w_prev], axis=0)
            self.results["velocity"] = np.stack([self.u, self.v, self.w], axis=0)
            self.results["pressure"] = self.p.copy()

            div = self._compute_divergence(self.u, self.v, self.w)
            max_div = np.max(np.abs(div))

            if not np.isfinite(max_div):
                logger.error("Divergence is NaN, reverting to previous step")
                self.u = self.u_prev
                self.v = self.v_prev
                self.w = self.w_prev
                self.p = self.p_prev
                return False

            if actual_dt < dt:
                extra_steps = int(np.ceil(dt / actual_dt)) - 1
                for _ in range(min(extra_steps, 10)):
                    success = self.solve_step(dt - actual_dt)
                    if not success:
                        return False
                    actual_dt += actual_dt
                    if actual_dt >= dt:
                        break

            return max_div < 1e-2

        except Exception as e:
            logger.error(f"Solver step failed: {e}", exc_info=True)
            self.u = self.u_prev if self.u_prev is not None else self.u
            self.v = self.v_prev if self.v_prev is not None else self.v
            self.w = self.w_prev if self.w_prev is not None else self.w
            self.p = self.p_prev if self.p_prev is not None else self.p
            return False

    def _compute_advection_diffusion(self, dt: float, nu: float) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
        u, v, w = self.u, self.v, self.w
        dx, dy, dz = self.dx, self.dy, self.dz

        lap_u = self._laplacian(u)
        lap_v = self._laplacian(v)
        lap_w = self._laplacian(w)

        adv_u = self._advection(u, u, v, w)
        adv_v = self._advection(v, u, v, w)
        adv_w = self._advection(w, u, v, w)

        u_star = u + dt * (-adv_u + nu * lap_u)
        v_star = v + dt * (-adv_v + nu * lap_v)
        w_star = w + dt * (-adv_w + nu * lap_w)

        return u_star, v_star, w_star

    def _laplacian(self, f: np.ndarray) -> np.ndarray:
        dx, dy, dz = self.dx, self.dy, self.dz
        lap = np.zeros_like(f)

        lap[1:-1, 1:-1, 1:-1] = (
            (f[2:, 1:-1, 1:-1] - 2 * f[1:-1, 1:-1, 1:-1] + f[:-2, 1:-1, 1:-1]) / dx**2 +
            (f[1:-1, 2:, 1:-1] - 2 * f[1:-1, 1:-1, 1:-1] + f[1:-1, :-2, 1:-1]) / dy**2 +
            (f[1:-1, 1:-1, 2:] - 2 * f[1:-1, 1:-1, 1:-1] + f[1:-1, 1:-1, :-2]) / dz**2
        )

        return lap

    def _advection(self, f: np.ndarray, u: np.ndarray, v: np.ndarray, w: np.ndarray) -> np.ndarray:
        dx, dy, dz = self.dx, self.dy, self.dz
        adv = np.zeros_like(f)

        u_avg = (u[1:-1, 1:-1, 1:-1] + np.abs(u[1:-1, 1:-1, 1:-1])) / 2
        u_avg_neg = (u[1:-1, 1:-1, 1:-1] - np.abs(u[1:-1, 1:-1, 1:-1])) / 2

        df_dx = (
            u_avg * (f[1:-1, 1:-1, 1:-1] - f[:-2, 1:-1, 1:-1]) / dx +
            u_avg_neg * (f[2:, 1:-1, 1:-1] - f[1:-1, 1:-1, 1:-1]) / dx
        )

        v_avg = (v[1:-1, 1:-1, 1:-1] + np.abs(v[1:-1, 1:-1, 1:-1])) / 2
        v_avg_neg = (v[1:-1, 1:-1, 1:-1] - np.abs(v[1:-1, 1:-1, 1:-1])) / 2

        df_dy = (
            v_avg * (f[1:-1, 1:-1, 1:-1] - f[1:-1, :-2, 1:-1]) / dy +
            v_avg_neg * (f[1:-1, 2:, 1:-1] - f[1:-1, 1:-1, 1:-1]) / dy
        )

        w_avg = (w[1:-1, 1:-1, 1:-1] + np.abs(w[1:-1, 1:-1, 1:-1])) / 2
        w_avg_neg = (w[1:-1, 1:-1, 1:-1] - np.abs(w[1:-1, 1:-1, 1:-1])) / 2

        df_dz = (
            w_avg * (f[1:-1, 1:-1, 1:-1] - f[1:-1, 1:-1, :-2]) / dz +
            w_avg_neg * (f[1:-1, 1:-1, 2:] - f[1:-1, 1:-1, 1:-1]) / dz
        )

        adv[1:-1, 1:-1, 1:-1] = df_dx + df_dy + df_dz

        return adv

    def _solve_pressure_poisson(self, u_star: np.ndarray, v_star: np.ndarray, w_star: np.ndarray,
                                 dt: float, rho: float) -> np.ndarray:
        dx, dy, dz = self.dx, self.dy, self.dz
        p = self.p.copy()

        div_star = self._compute_divergence(u_star, v_star, w_star)

        max_iter = 50
        tol = 1e-5

        for _ in range(max_iter):
            p_old = p.copy()

            p[1:-1, 1:-1, 1:-1] = (
                (dy**2 * dz**2 * (p_old[2:, 1:-1, 1:-1] + p_old[:-2, 1:-1, 1:-1]) +
                 dx**2 * dz**2 * (p_old[1:-1, 2:, 1:-1] + p_old[1:-1, :-2, 1:-1]) +
                 dx**2 * dy**2 * (p_old[1:-1, 1:-1, 2:] + p_old[1:-1, 1:-1, :-2]) -
                 dx**2 * dy**2 * dz**2 * rho / dt * div_star[1:-1, 1:-1, 1:-1]) /
                (2 * (dy**2 * dz**2 + dx**2 * dz**2 + dx**2 * dy**2))
            )

            p[0, :, :] = p[1, :, :]
            p[-1, :, :] = p[-2, :, :]
            p[:, 0, :] = p[:, 1, :]
            p[:, -1, :] = p[:, -2, :]
            p[:, :, 0] = p[:, :, 1]
            p[:, :, -1] = p[:, :, -2]

            if np.max(np.abs(p - p_old)) < tol:
                break

        return p

    def _project_velocity(self, u_star: np.ndarray, v_star: np.ndarray, w_star: np.ndarray,
                          p: np.ndarray, dt: float, rho: float) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
        dx, dy, dz = self.dx, self.dy, self.dz

        u = u_star.copy()
        v = v_star.copy()
        w = w_star.copy()

        u[1:-1, 1:-1, 1:-1] -= dt / rho * (p[2:, 1:-1, 1:-1] - p[:-2, 1:-1, 1:-1]) / (2 * dx)
        v[1:-1, 1:-1, 1:-1] -= dt / rho * (p[1:-1, 2:, 1:-1] - p[1:-1, :-2, 1:-1]) / (2 * dy)
        w[1:-1, 1:-1, 1:-1] -= dt / rho * (p[1:-1, 1:-1, 2:] - p[1:-1, 1:-1, :-2]) / (2 * dz)

        return u, v, w

    def _compute_divergence(self, u: np.ndarray, v: np.ndarray, w: np.ndarray) -> np.ndarray:
        dx, dy, dz = self.dx, self.dy, self.dz
        div = np.zeros_like(u)

        div[1:-1, 1:-1, 1:-1] = (
            (u[2:, 1:-1, 1:-1] - u[:-2, 1:-1, 1:-1]) / (2 * dx) +
            (v[1:-1, 2:, 1:-1] - v[1:-1, :-2, 1:-1]) / (2 * dy) +
            (w[1:-1, 1:-1, 2:] - w[1:-1, 1:-1, :-2]) / (2 * dz)
        )

        return div

    def _compute_vorticity(self) -> np.ndarray:
        dx, dy, dz = self.dx, self.dy, self.dz
        u, v, w = self.u, self.v, self.w

        dudy = np.zeros_like(u)
        dudz = np.zeros_like(u)
        dvdx = np.zeros_like(u)
        dvdz = np.zeros_like(u)
        dwdx = np.zeros_like(u)
        dwdy = np.zeros_like(u)

        dudy[1:-1, 1:-1, 1:-1] = (u[1:-1, 2:, 1:-1] - u[1:-1, :-2, 1:-1]) / (2 * dy)
        dudz[1:-1, 1:-1, 1:-1] = (u[1:-1, 1:-1, 2:] - u[1:-1, 1:-1, :-2]) / (2 * dz)
        dvdx[1:-1, 1:-1, 1:-1] = (v[2:, 1:-1, 1:-1] - v[:-2, 1:-1, 1:-1]) / (2 * dx)
        dvdz[1:-1, 1:-1, 1:-1] = (v[1:-1, 1:-1, 2:] - v[1:-1, 1:-1, :-2]) / (2 * dz)
        dwdx[1:-1, 1:-1, 1:-1] = (w[2:, 1:-1, 1:-1] - w[:-2, 1:-1, 1:-1]) / (2 * dx)
        dwdy[1:-1, 1:-1, 1:-1] = (w[1:-1, 2:, 1:-1] - w[1:-1, :-2, 1:-1]) / (2 * dy)

        vort_x = dwdy - dvdz
        vort_y = dudz - dwdx
        vort_z = dvdx - dudy

        return np.stack([vort_x, vort_y, vort_z], axis=0)

    def get_results(self) -> Dict[str, np.ndarray]:
        results = {
            "velocity": np.stack([self.u, self.v, self.w], axis=0),
            "pressure": self.p.copy(),
            "coordinates": self._get_coordinates(),
            "vorticity": self._compute_vorticity(),
            "divergence": self._compute_divergence(self.u, self.v, self.w),
            "grid_size": np.array([self.nx, self.ny, self.nz]),
            "spacing": np.array([self.dx, self.dy, self.dz])
        }
        return results

    def save_results(self, output_path: Path) -> None:
        output_path.mkdir(parents=True, exist_ok=True)

        results = self.get_results()
        timestep_str = f"{self.current_time:.6f}".replace(".", "_")

        np.savez(
            output_path / f"timestep_{timestep_str}.npz",
            **results
        )

        metadata = {
            "simulation_id": self.config.name,
            "time": float(self.current_time),
            "density": float(self.config.fluid_params.density),
            "viscosity": float(self.config.fluid_params.viscosity),
            "grid_size": [int(self.nx), int(self.ny), int(self.nz)],
            "domain_size": list(self.config.mesh_config.domain_size),
            "fields": ["velocity", "pressure", "vorticity", "divergence"]
        }

        with open(output_path / f"metadata_{timestep_str}.json", "w") as f:
            json.dump(metadata, f, indent=2)

        logger.info(f"Saved results to {output_path}")


class NavierStokesFEniCS(FluidSolver):
    def __init__(self, config: SimulationConfig):
        super().__init__(config)
        self._fenics_available = self._check_fenics()

    def _check_fenics(self) -> bool:
        try:
            import dolfin
            return True
        except ImportError:
            logger.warning("FEniCS is not installed, falling back to FDM solver")
            return False

    def initialize(self) -> None:
        if not self._fenics_available:
            logger.warning("FEniCS not available, initializing FDM solver instead")
            self._fdm_solver = NavierStokesFDM(self.config)
            self._fdm_solver.initialize()
            return

        logger.info("Initializing FEniCS solver")
        self._initialize_fenics()

    def _initialize_fenics(self) -> None:
        try:
            from dolfin import (
                UnitCubeMesh, BoxMesh, Point,
                FunctionSpace, VectorFunctionSpace,
                Function, TrialFunction, TestFunction,
                Constant, DirichletBC,
                grad, div, dot, dx, ds,
                solve, inner
            )

            mesh_cfg = self.config.mesh_config
            nx, ny, nz = mesh_cfg.resolution, mesh_cfg.resolution, mesh_cfg.resolution // 2
            Lx, Ly, Lz = mesh_cfg.domain_size

            self.mesh = BoxMesh(Point(0, 0, 0), Point(Lx, Ly, Lz), nx, ny, nz)

            self.V = VectorFunctionSpace(self.mesh, 'P', 2)
            self.Q = FunctionSpace(self.mesh, 'P', 1)

            self.u = Function(self.V)
            self.v = TestFunction(self.V)
            self.u_prev = Function(self.V)

            self.p = Function(self.Q)
            self.q = TestFunction(self.Q)
            self.p_prev = Function(self.Q)

            u0, v0, w0 = self.config.fluid_params.initial_velocity
            self._initial_velocity = Constant((u0, v0, w0))
            self._initial_pressure = Constant(self.config.fluid_params.initial_pressure)

            self.u.interpolate(self._initial_velocity)
            self.u_prev.interpolate(self._initial_velocity)
            self.p.interpolate(self._initial_pressure)
            self.p_prev.interpolate(self._initial_pressure)

            logger.info("FEniCS solver initialized successfully")

        except Exception as e:
            logger.error(f"Failed to initialize FEniCS: {e}")
            self._fenics_available = False
            self._fdm_solver = NavierStokesFDM(self.config)
            self._fdm_solver.initialize()

    def apply_boundary_conditions(self) -> None:
        if not self._fenics_available:
            self._fdm_solver.apply_boundary_conditions()
            return

        self._apply_bc_fenics()

    def _apply_bc_fenics(self) -> None:
        try:
            from dolfin import DirichletBC, Constant

            def boundary(x, on_boundary):
                return on_boundary

            noslip = Constant((0, 0, 0))
            self.bcu = DirichletBC(self.V, noslip, boundary)

            def outflow_boundary(x, on_boundary):
                return on_boundary and x[0] > 0.99

            self.bcp = DirichletBC(self.Q, Constant(0), outflow_boundary)

        except Exception as e:
            logger.error(f"Failed to apply FEniCS BC: {e}")

    def solve_step(self, dt: float) -> bool:
        if not self._fenics_available:
            return self._fdm_solver.solve_step(dt)

        return self._solve_step_fenics(dt)

    def _solve_step_fenics(self, dt: float) -> bool:
        try:
            from dolfin import (
                TrialFunction, TestFunction, Constant,
                grad, div, dot, dx, solve, inner, lhs, rhs
            )

            rho = Constant(self.config.fluid_params.density)
            nu = Constant(self.config.fluid_params.viscosity / self.config.fluid_params.density)
            dt_const = Constant(dt)

            u, v = TrialFunction(self.V), TestFunction(self.V)
            u_prev = self.u_prev

            F1 = rho * dot((u - u_prev) / dt_const, v) * dx
            F1 += rho * dot(dot(u_prev, grad(u_prev)), v) * dx
            F1 += nu * inner(grad(u), grad(v)) * dx

            a1 = lhs(F1)
            L1 = rhs(F1)

            u_star = Function(self.V)
            solve(a1 == L1, u_star, self.bcu)

            p, q = TrialFunction(self.Q), TestFunction(self.Q)
            a2 = dot(grad(p), grad(q)) * dx
            L2 = -rho / dt_const * div(u_star) * q * dx

            dp = Function(self.Q)
            solve(a2 == L2, dp, self.bcp)

            self.p.vector()[:] = self.p_prev.vector() + dp.vector()

            u, v = TrialFunction(self.V), TestFunction(self.V)
            a3 = dot(u, v) * dx
            L3 = dot(u_star, v) * dx - dt_const / rho * dot(grad(dp), v) * dx

            solve(a3 == L3, self.u)

            self.u_prev.assign(self.u)
            self.p_prev.assign(self.p)

            return True

        except Exception as e:
            logger.error(f"FEniCS solve step failed: {e}")
            return False

    def get_results(self) -> Dict[str, np.ndarray]:
        if not self._fenics_available:
            return self._fdm_solver.get_results()

        return self._get_results_fenics()

    def _get_results_fenics(self) -> Dict[str, np.ndarray]:
        try:
            mesh_cfg = self.config.mesh_config
            nx, ny, nz = mesh_cfg.resolution, mesh_cfg.resolution, mesh_cfg.resolution // 2
            Lx, Ly, Lz = mesh_cfg.domain_size

            x = np.linspace(0, Lx, nx)
            y = np.linspace(0, Ly, ny)
            z = np.linspace(0, Lz, nz)
            X, Y, Z = np.meshgrid(x, y, z, indexing='ij')

            u_vals = np.zeros_like(X)
            v_vals = np.zeros_like(Y)
            w_vals = np.zeros_like(Z)
            p_vals = np.zeros_like(X)

            from dolfin import Point

            for i in range(nx):
                for j in range(ny):
                    for k in range(nz):
                        pt = Point(X[i, j, k], Y[i, j, k], Z[i, j, k])
                        u_vals[i, j, k] = self.u(pt)[0]
                        v_vals[i, j, k] = self.u(pt)[1]
                        w_vals[i, j, k] = self.u(pt)[2]
                        p_vals[i, j, k] = self.p(pt)

            return {
                "velocity": np.stack([u_vals, v_vals, w_vals], axis=0),
                "pressure": p_vals,
                "coordinates": np.stack([X, Y, Z], axis=0),
                "grid_size": np.array([nx, ny, nz]),
                "spacing": np.array([Lx/(nx-1), Ly/(ny-1), Lz/(nz-1)])
            }

        except Exception as e:
            logger.error(f"Failed to get FEniCS results: {e}")
            return self._fdm_solver.get_results()

    def save_results(self, output_path: Path) -> None:
        if not self._fenics_available:
            self._fdm_solver.save_results(output_path)
            return

        try:
            from dolfin import XDMFFile

            output_path.mkdir(parents=True, exist_ok=True)
            timestep_str = f"{self.current_time:.6f}".replace(".", "_")

            with XDMFFile(str(output_path / f"velocity_{timestep_str}.xdmf")) as f:
                f.write(self.u)

            with XDMFFile(str(output_path / f"pressure_{timestep_str}.xdmf")) as f:
                f.write(self.p)

            np.savez(
                output_path / f"timestep_{timestep_str}_grid.npz",
                **self._get_results_fenics()
            )

        except Exception as e:
            logger.error(f"Failed to save FEniCS results: {e}")
            self._fdm_solver.save_results(output_path)
