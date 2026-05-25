import { create } from 'zustand'

const defaultConfig = {
  name: 'default_simulation',
  description: '',
  fluid_params: {
    density: 1000.0,
    viscosity: 0.001,
    initial_velocity: [0.0, 0.0, 0.0],
    initial_pressure: 101325.0,
  },
  boundary_conditions: [],
  mesh_config: {
    resolution: 32,
    domain_size: [1.0, 1.0, 0.5],
    mesh_type: 'structured',
  },
  solver_config: {
    time_step: 0.001,
    total_time: 1.0,
    max_iterations: 1000,
    tolerance: 0.000001,
    solver_type: 'fdm',
  },
  processing_config: {
    downsample_factor: 2,
    interpolation_method: 'linear',
    output_format: 'json',
  },
}

const useSimulationStore = create((set, get) => ({
  currentConfig: { ...defaultConfig },
  simulations: [],
  templates: [],
  currentSimulation: null,
  visualizationData: null,
  selectedTimestep: 0,
  isPlaying: false,
  visualizationSettings: {
    showVelocity: true,
    showPressure: true,
    showVorticity: false,
    velocityScale: 0.1,
    slicePosition: 0.5,
    sliceAxis: 'z',
    colormap: 'viridis',
    glyphDensity: 50,
  },

  setConfig: (config) => set({ currentConfig: { ...config } }),

  updateFluidParams: (params) =>
    set((state) => ({
      currentConfig: {
        ...state.currentConfig,
        fluid_params: { ...state.currentConfig.fluid_params, ...params },
      },
    })),

  updateMeshConfig: (config) =>
    set((state) => ({
      currentConfig: {
        ...state.currentConfig,
        mesh_config: { ...state.currentConfig.mesh_config, ...config },
      },
    })),

  updateSolverConfig: (config) =>
    set((state) => ({
      currentConfig: {
        ...state.currentConfig,
        solver_config: { ...state.currentConfig.solver_config, ...config },
      },
    })),

  updateProcessingConfig: (config) =>
    set((state) => ({
      currentConfig: {
        ...state.currentConfig,
        processing_config: { ...state.currentConfig.processing_config, ...config },
      },
    })),

  addBoundaryCondition: (bc) =>
    set((state) => ({
      currentConfig: {
        ...state.currentConfig,
        boundary_conditions: [...state.currentConfig.boundary_conditions, bc],
      },
    })),

  removeBoundaryCondition: (index) =>
    set((state) => ({
      currentConfig: {
        ...state.currentConfig,
        boundary_conditions: state.currentConfig.boundary_conditions.filter(
          (_, i) => i !== index
        ),
      },
    })),

  setSimulations: (simulations) => set({ simulations }),

  addSimulation: (simulation) =>
    set((state) => ({
      simulations: [...state.simulations, simulation],
    })),

  updateSimulation: (simulationId, updates) =>
    set((state) => ({
      simulations: state.simulations.map((s) =>
        s.simulation_id === simulationId ? { ...s, ...updates } : s
      ),
    })),

  setCurrentSimulation: (simulation) => set({ currentSimulation: simulation }),

  setVisualizationData: (data) => set({ visualizationData: data }),

  setSelectedTimestep: (timestep) => set({ selectedTimestep: timestep }),

  setIsPlaying: (playing) => set({ isPlaying: playing }),

  updateVisualizationSettings: (settings) =>
    set((state) => ({
      visualizationSettings: { ...state.visualizationSettings, ...settings },
    })),

  setTemplates: (templates) => set({ templates }),

  addTemplate: (template) =>
    set((state) => ({
      templates: [...state.templates, template],
    })),

  removeTemplate: (templateId) =>
    set((state) => ({
      templates: state.templates.filter((t) => t.template_id !== templateId),
    })),

  loadTemplate: (template) =>
    set({
      currentConfig: { ...template.config, name: template.config.name + '_copy' },
    }),

  resetConfig: () => set({ currentConfig: { ...defaultConfig } }),
}))

export default useSimulationStore
