from abc import ABC, abstractmethod
from typing import Dict, Any, List
import numpy as np
from pathlib import Path

from ..models import SimulationConfig


class FluidSolver(ABC):
    def __init__(self, config: SimulationConfig):
        self.config = config
        self.mesh = None
        self.results = {}
        self.current_time = 0.0

    @abstractmethod
    def initialize(self) -> None:
        pass

    @abstractmethod
    def apply_boundary_conditions(self) -> None:
        pass

    @abstractmethod
    def solve_step(self, dt: float) -> bool:
        pass

    @abstractmethod
    def get_results(self) -> Dict[str, np.ndarray]:
        pass

    @abstractmethod
    def save_results(self, output_path: Path) -> None:
        pass

    def run(self) -> List[float]:
        self.initialize()
        self.apply_boundary_conditions()

        timesteps = []
        solver_cfg = self.config.solver_config
        dt = solver_cfg.time_step
        total_time = solver_cfg.total_time
        max_iter = solver_cfg.max_iterations
        tolerance = solver_cfg.tolerance

        iteration = 0
        while self.current_time < total_time and iteration < max_iter:
            converged = self.solve_step(dt)
            self.current_time += dt
            timesteps.append(self.current_time)

            if converged and self._check_convergence(tolerance):
                break

            iteration += 1

        return timesteps

    def _check_convergence(self, tolerance: float) -> bool:
        if "velocity" in self.results and "velocity_prev" in self.results:
            diff = np.linalg.norm(
                self.results["velocity"] - self.results["velocity_prev"]
            )
            return diff < tolerance
        return False


def create_solver(config: SimulationConfig) -> FluidSolver:
    solver_type = config.solver_config.solver_type.lower()

    if solver_type in ["fdm", "chorin", "projection"]:
        from .navier_stokes import NavierStokesFDM
        return NavierStokesFDM(config)
    elif solver_type in ["fenics", "fem"]:
        from .navier_stokes import NavierStokesFEniCS
        return NavierStokesFEniCS(config)
    else:
        from .navier_stokes import NavierStokesFDM
        return NavierStokesFDM(config)
