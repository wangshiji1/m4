import axios from 'axios'

const API_BASE_URL = '/api/v1'

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 300000,
  headers: {
    'Content-Type': 'application/json',
  },
})

api.interceptors.response.use(
  (response) => response,
  (error) => {
    console.error('API Error:', error)
    if (error.response) {
      console.error('Response data:', error.response.data)
    }
    return Promise.reject(error)
  }
)

export const simulationAPI = {
  createSimulation: (config) => api.post('/simulations', config),

  listSimulations: (status) =>
    api.get('/simulations', { params: status ? { status } : {} }),

  getSimulation: (simulationId) => api.get(`/simulations/${simulationId}`),

  getSimulationStatus: (simulationId) =>
    api.get(`/simulations/${simulationId}/status`),

  getSimulationData: (simulationId, timestep) =>
    api.get(`/simulations/${simulationId}/data/${timestep}`),

  getVisualizationData: (simulationId) =>
    api.get(`/simulations/${simulationId}/visualization`),

  deleteSimulation: (simulationId) =>
    api.delete(`/simulations/${simulationId}`),

  compareSimulations: (id1, id2, fields = ['velocity', 'pressure']) =>
    api.post('/simulations/compare', {
      simulation_id_1: id1,
      simulation_id_2: id2,
      compare_fields: fields,
      compute_derived: true
    }),

  exportSimulation: (id, format = 'vtk', fields = ['velocity', 'pressure', 'vorticity']) =>
    api.post(`/simulations/${id}/export`, {
      simulation_id: id,
      export_format: format,
      include_fields: fields
    }, { responseType: 'blob' }),
}

export const parameterScanAPI = {
  createScan: (request) => api.post('/parameter-scans', request),

  listScans: () => api.get('/parameter-scans'),

  getScan: (scanId) => api.get(`/parameter-scans/${scanId}`),
}

export const templateAPI = {
  createTemplate: (name, description, config, category = 'default') =>
    api.post('/templates', null, {
      params: { name, description, category },
      data: config,
    }),

  listTemplates: (category) =>
    api.get('/templates', { params: category ? { category } : {} }),

  getTemplate: (templateId) => api.get(`/templates/${templateId}`),

  deleteTemplate: (templateId) => api.delete(`/templates/${templateId}`),
}

export const metadataAPI = {
  getBoundaryConditionTypes: () => api.get('/boundary-conditions/types'),

  getSolverTypes: () => api.get('/solvers/types'),

  healthCheck: () => api.get('/'),
}

export default api
