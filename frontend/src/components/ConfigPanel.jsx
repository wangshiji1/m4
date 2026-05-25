import React, { useState, useEffect } from 'react'
import {
  Form,
  Input,
  InputNumber,
  Select,
  Button,
  Card,
  Row,
  Col,
  Divider,
  Typography,
  List,
  Tag,
  Space,
  Modal,
  message,
  Switch,
} from 'antd'
import {
  PlusOutlined,
  DeleteOutlined,
  SaveOutlined,
  ReloadOutlined,
} from '@ant-design/icons'

import useSimulationStore from '../store'
import { metadataAPI, templateAPI } from '../services/api'

const { Title, Text } = Typography
const { Option } = Select

function ConfigPanel() {
  const [form] = Form.useForm()
  const [bcForm] = Form.useForm()
  const {
    currentConfig,
    updateFluidParams,
    updateMeshConfig,
    updateSolverConfig,
    updateProcessingConfig,
    addBoundaryCondition,
    removeBoundaryCondition,
    resetConfig,
  } = useSimulationStore()

  const [bcModalVisible, setBcModalVisible] = useState(false)
  const [bcTypes, setBcTypes] = useState([])
  const [boundaries, setBoundaries] = useState([])
  const [solverTypes, setSolverTypes] = useState([])
  const [saveModalVisible, setSaveModalVisible] = useState(false)
  const [templateForm] = Form.useForm()

  useEffect(() => {
    loadMetadata()
    form.setFieldsValue(currentConfig)
  }, [])

  useEffect(() => {
    form.setFieldsValue(currentConfig)
  }, [currentConfig])

  const loadMetadata = async () => {
    try {
      const [bcResponse, solverResponse] = await Promise.all([
        metadataAPI.getBoundaryConditionTypes(),
        metadataAPI.getSolverTypes(),
      ])
      setBcTypes(bcResponse.data.types)
      setBoundaries(bcResponse.data.boundaries)
      setSolverTypes(solverResponse.data.solvers)
    } catch (error) {
      console.error('Failed to load metadata:', error)
    }
  }

  const handleFluidParamsChange = (changedValues) => {
    updateFluidParams(changedValues)
  }

  const handleMeshConfigChange = (changedValues) => {
    updateMeshConfig(changedValues)
  }

  const handleSolverConfigChange = (changedValues) => {
    updateSolverConfig(changedValues)
  }

  const handleProcessingConfigChange = (changedValues) => {
    updateProcessingConfig(changedValues)
  }

  const handleAddBC = () => {
    bcForm.resetFields()
    setBcModalVisible(true)
  }

  const handleBCSubmit = async () => {
    try {
      const values = await bcForm.validateFields()
      const bc = {
        name: values.name,
        type: values.type,
        boundary: values.boundary,
        value: values.value,
      }
      if (values.type === 'inflow' || values.type === 'dirichlet') {
        bc.velocity = [values.velocity_x || 0, values.velocity_y || 0, values.velocity_z || 0]
      }
      addBoundaryCondition(bc)
      setBcModalVisible(false)
      message.success('边界条件已添加')
    } catch (error) {
      console.error('Validation failed:', error)
    }
  }

  const handleSaveTemplate = async () => {
    try {
      const values = await templateForm.validateFields()
      await templateAPI.createTemplate(
        values.name,
        values.description,
        currentConfig,
        values.category || 'custom'
      )
      message.success('模板保存成功')
      setSaveModalVisible(false)
      templateForm.resetFields()
    } catch (error) {
      message.error('保存失败: ' + (error.response?.data?.detail || error.message))
    }
  }

  const handleReset = () => {
    Modal.confirm({
      title: '确定重置所有配置？',
      content: '这将恢复到默认配置值。',
      onOk: () => {
        resetConfig()
        message.success('配置已重置')
      },
    })
  }

  return (
    <div>
      <Row gutter={[16, 16]}>
        <Col xs={24} xl={12}>
          <Card
            title="流体参数"
            extra={
              <Tag color="blue">Fluid Properties</Tag>
            }
          >
            <Form
              layout="vertical"
              form={form}
              initialValues={currentConfig}
              onValuesChange={handleFluidParamsChange}
              fields={[
                { name: ['fluid_params', 'density'], value: currentConfig.fluid_params.density },
                { name: ['fluid_params', 'viscosity'], value: currentConfig.fluid_params.viscosity },
                { name: ['fluid_params', 'initial_pressure'], value: currentConfig.fluid_params.initial_pressure },
              ]}
            >
              <Form.Item
                label="密度 (kg/m³)"
                name={['fluid_params', 'density']}
                rules={[{ required: true, message: '请输入密度' }]}
              >
                <InputNumber
                  style={{ width: '100%' }}
                  min={0.1}
                  max={10000}
                  step={10}
                  onChange={(value) => handleFluidParamsChange({ density: value })}
                />
              </Form.Item>

              <Form.Item
                label="动力粘度 (Pa·s)"
                name={['fluid_params', 'viscosity']}
                rules={[{ required: true, message: '请输入粘度' }]}
              >
                <InputNumber
                  style={{ width: '100%' }}
                  min={1e-6}
                  max={1}
                  step={1e-4}
                  onChange={(value) => handleFluidParamsChange({ viscosity: value })}
                />
              </Form.Item>

              <Row gutter={8}>
                <Col span={8}>
                  <Form.Item label="初始速度 X (m/s)" name={['fluid_params', 'initial_velocity', 0]}>
                    <InputNumber
                      style={{ width: '100%' }}
                      step={0.1}
                      onChange={(value) => {
                        const vel = [...currentConfig.fluid_params.initial_velocity]
                        vel[0] = value
                        handleFluidParamsChange({ initial_velocity: vel })
                      }}
                    />
                  </Form.Item>
                </Col>
                <Col span={8}>
                  <Form.Item label="初始速度 Y (m/s)" name={['fluid_params', 'initial_velocity', 1]}>
                    <InputNumber
                      style={{ width: '100%' }}
                      step={0.1}
                      onChange={(value) => {
                        const vel = [...currentConfig.fluid_params.initial_velocity]
                        vel[1] = value
                        handleFluidParamsChange({ initial_velocity: vel })
                      }}
                    />
                  </Form.Item>
                </Col>
                <Col span={8}>
                  <Form.Item label="初始速度 Z (m/s)" name={['fluid_params', 'initial_velocity', 2]}>
                    <InputNumber
                      style={{ width: '100%' }}
                      step={0.1}
                      onChange={(value) => {
                        const vel = [...currentConfig.fluid_params.initial_velocity]
                        vel[2] = value
                        handleFluidParamsChange({ initial_velocity: vel })
                      }}
                    />
                  </Form.Item>
                </Col>
              </Row>

              <Form.Item
                label="初始压力 (Pa)"
                name={['fluid_params', 'initial_pressure']}
              >
                <InputNumber
                  style={{ width: '100%' }}
                  min={0}
                  step={100}
                  onChange={(value) => handleFluidParamsChange({ initial_pressure: value })}
                />
              </Form.Item>
            </Form>
          </Card>

          <Card
            title="网格配置"
            extra={<Tag color="green">Mesh</Tag>}
            style={{ marginTop: 16 }}
          >
            <Form
              layout="vertical"
              onValuesChange={handleMeshConfigChange}
            >
              <Form.Item label="网格分辨率">
                <InputNumber
                  style={{ width: '100%' }}
                  min={8}
                  max={128}
                  step={4}
                  value={currentConfig.mesh_config.resolution}
                  onChange={(value) => handleMeshConfigChange({ resolution: value })}
                  addonBefore="NxNx(N/2)"
                />
              </Form.Item>

              <Row gutter={8}>
                <Col span={8}>
                  <Form.Item label="X方向长度 (m)">
                    <InputNumber
                      style={{ width: '100%' }}
                      min={0.1}
                      step={0.1}
                      value={currentConfig.mesh_config.domain_size[0]}
                      onChange={(value) => {
                        const size = [...currentConfig.mesh_config.domain_size]
                        size[0] = value
                        handleMeshConfigChange({ domain_size: size })
                      }}
                    />
                  </Form.Item>
                </Col>
                <Col span={8}>
                  <Form.Item label="Y方向长度 (m)">
                    <InputNumber
                      style={{ width: '100%' }}
                      min={0.1}
                      step={0.1}
                      value={currentConfig.mesh_config.domain_size[1]}
                      onChange={(value) => {
                        const size = [...currentConfig.mesh_config.domain_size]
                        size[1] = value
                        handleMeshConfigChange({ domain_size: size })
                      }}
                    />
                  </Form.Item>
                </Col>
                <Col span={8}>
                  <Form.Item label="Z方向长度 (m)">
                    <InputNumber
                      style={{ width: '100%' }}
                      min={0.1}
                      step={0.1}
                      value={currentConfig.mesh_config.domain_size[2]}
                      onChange={(value) => {
                        const size = [...currentConfig.mesh_config.domain_size]
                        size[2] = value
                        handleMeshConfigChange({ domain_size: size })
                      }}
                    />
                  </Form.Item>
                </Col>
              </Row>

              <Form.Item label="网格类型">
                <Select
                  value={currentConfig.mesh_config.mesh_type}
                  onChange={(value) => handleMeshConfigChange({ mesh_type: value })}
                >
                  <Option value="structured">结构化网格</Option>
                  <Option value="unstructured">非结构化网格</Option>
                </Select>
              </Form.Item>

              <div style={{ fontSize: 12, color: '#666' }}>
                网格总数: {(currentConfig.mesh_config.resolution ** 3) / 2 | 0} 个单元
              </div>
            </Form>
          </Card>
        </Col>

        <Col xs={24} xl={12}>
          <Card
            title="求解器配置"
            extra={<Tag color="orange">Solver</Tag>}
          >
            <Form
              layout="vertical"
              onValuesChange={handleSolverConfigChange}
            >
              <Form.Item label="求解器类型">
                <Select
                  value={currentConfig.solver_config.solver_type}
                  onChange={(value) => handleSolverConfigChange({ solver_type: value })}
                >
                  {solverTypes.map((solver) => (
                    <Option key={solver.id} value={solver.id}>
                      {solver.name}
                    </Option>
                  ))}
                </Select>
              </Form.Item>

              <Row gutter={8}>
                <Col span={12}>
                  <Form.Item label="时间步长 (s)">
                    <InputNumber
                      style={{ width: '100%' }}
                      min={1e-6}
                      max={0.1}
                      step={1e-4}
                      value={currentConfig.solver_config.time_step}
                      onChange={(value) => handleSolverConfigChange({ time_step: value })}
                    />
                  </Form.Item>
                </Col>
                <Col span={12}>
                  <Form.Item label="总仿真时间 (s)">
                    <InputNumber
                      style={{ width: '100%' }}
                      min={0.1}
                      max={100}
                      step={0.1}
                      value={currentConfig.solver_config.total_time}
                      onChange={(value) => handleSolverConfigChange({ total_time: value })}
                    />
                  </Form.Item>
                </Col>
              </Row>

              <Row gutter={8}>
                <Col span={12}>
                  <Form.Item label="最大迭代次数">
                    <InputNumber
                      style={{ width: '100%' }}
                      min={10}
                      max={10000}
                      step={100}
                      value={currentConfig.solver_config.max_iterations}
                      onChange={(value) => handleSolverConfigChange({ max_iterations: value })}
                    />
                  </Form.Item>
                </Col>
                <Col span={12}>
                  <Form.Item label="收敛容差">
                    <InputNumber
                      style={{ width: '100%' }}
                      min={1e-10}
                      max={1e-3}
                      step={1e-7}
                      value={currentConfig.solver_config.tolerance}
                      onChange={(value) => handleSolverConfigChange({ tolerance: value })}
                    />
                  </Form.Item>
                </Col>
              </Row>

              <div style={{ fontSize: 12, color: '#666' }}>
                预计时间步数: {Math.ceil(currentConfig.solver_config.total_time / currentConfig.solver_config.time_step)} 步
              </div>
            </Form>
          </Card>

          <Card
            title="数据处理配置"
            extra={<Tag color="purple">Processing</Tag>}
            style={{ marginTop: 16 }}
          >
            <Form
              layout="vertical"
              onValuesChange={handleProcessingConfigChange}
            >
              <Form.Item label="降采样因子">
                <InputNumber
                  style={{ width: '100%' }}
                  min={1}
                  max={8}
                  value={currentConfig.processing_config.downsample_factor}
                  onChange={(value) => updateProcessingConfig({ downsample_factor: value })}
                />
              </Form.Item>

              <Form.Item label="插值方法">
                <Select
                  value={currentConfig.processing_config.interpolation_method}
                  onChange={(value) => updateProcessingConfig({ interpolation_method: value })}
                >
                  <Option value="linear">线性插值</Option>
                  <Option value="nearest">最近邻插值</Option>
                  <Option value="cubic">三次插值</Option>
                </Select>
              </Form.Item>
            </Form>
          </Card>
        </Col>
      </Row>

      <Card
        title="边界条件"
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={handleAddBC}>
            添加边界条件
          </Button>
        }
        style={{ marginTop: 16 }}
      >
        {currentConfig.boundary_conditions.length === 0 ? (
          <div style={{ textAlign: 'center', color: '#999', padding: '24px' }}>
            暂无边界条件，点击上方按钮添加
          </div>
        ) : (
          <List
            dataSource={currentConfig.boundary_conditions}
            renderItem={(item, index) => (
              <List.Item
                actions={[
                  <Button
                    type="text"
                    danger
                    icon={<DeleteOutlined />}
                    onClick={() => removeBoundaryCondition(index)}
                  >
                    删除
                  </Button>,
                ]}
              >
                <List.Item.Meta
                  title={item.name}
                  description={
                    <Space>
                      <Tag color="blue">{item.type}</Tag>
                      <Tag color="green">{item.boundary}</Tag>
                      {item.value !== undefined && (
                        <Text type="secondary">值: {item.value}</Text>
                      )}
                      {item.velocity && (
                        <Text type="secondary">
                          速度: [{item.velocity.join(', ')}]
                        </Text>
                      )}
                    </Space>
                  }
                />
              </List.Item>
            )}
          />
        )}
      </Card>

      <div style={{ marginTop: 24, textAlign: 'right' }}>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={handleReset}>
            重置配置
          </Button>
          <Button
            type="primary"
            icon={<SaveOutlined />}
            onClick={() => setSaveModalVisible(true)}
          >
            保存为模板
          </Button>
        </Space>
      </div>

      <Modal
        title="添加边界条件"
        open={bcModalVisible}
        onOk={handleBCSubmit}
        onCancel={() => setBcModalVisible(false)}
        okText="添加"
        cancelText="取消"
      >
        <Form form={bcForm} layout="vertical">
          <Form.Item
            label="名称"
            name="name"
            rules={[{ required: true, message: '请输入名称' }]}
          >
            <Input placeholder="例如：入口边界" />
          </Form.Item>

          <Form.Item
            label="边界类型"
            name="type"
            rules={[{ required: true, message: '请选择边界类型' }]}
          >
            <Select placeholder="选择边界类型">
              {bcTypes.map((type) => (
                <Option key={type.id} value={type.id}>
                  {type.name} - {type.description}
                </Option>
              ))}
            </Select>
          </Form.Item>

          <Form.Item
            label="边界位置"
            name="boundary"
            rules={[{ required: true, message: '请选择边界位置' }]}
          >
            <Select placeholder="选择边界位置">
              {boundaries.map((b) => (
                <Option key={b.id} value={b.id}>
                  {b.name}
                </Option>
              ))}
            </Select>
          </Form.Item>

          <Form.Item noStyle shouldUpdate>
            {({ getFieldValue }) => {
              const type = getFieldValue('type')
              if (type === 'inflow' || type === 'dirichlet') {
                return (
                  <>
                    <Form.Item label="数值" name="value">
                      <InputNumber style={{ width: '100%' }} />
                    </Form.Item>
                    <Row gutter={8}>
                      <Col span={8}>
                        <Form.Item label="速度 X" name="velocity_x">
                          <InputNumber style={{ width: '100%' }} step={0.1} />
                        </Form.Item>
                      </Col>
                      <Col span={8}>
                        <Form.Item label="速度 Y" name="velocity_y">
                          <InputNumber style={{ width: '100%' }} step={0.1} />
                        </Form.Item>
                      </Col>
                      <Col span={8}>
                        <Form.Item label="速度 Z" name="velocity_z">
                          <InputNumber style={{ width: '100%' }} step={0.1} />
                        </Form.Item>
                      </Col>
                    </Row>
                  </>
                )
              }
              return null
            }}
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="保存为配置模板"
        open={saveModalVisible}
        onOk={handleSaveTemplate}
        onCancel={() => setSaveModalVisible(false)}
        okText="保存"
        cancelText="取消"
      >
        <Form form={templateForm} layout="vertical">
          <Form.Item
            label="模板名称"
            name="name"
            rules={[{ required: true, message: '请输入模板名称' }]}
          >
            <Input placeholder="例如：高速水流仿真" />
          </Form.Item>

          <Form.Item
            label="描述"
            name="description"
            rules={[{ required: true, message: '请输入描述' }]}
          >
            <Input.TextArea rows={3} placeholder="描述此配置的用途和特点" />
          </Form.Item>

          <Form.Item label="分类" name="category">
            <Select defaultValue="custom">
              <Option value="benchmark">基准算例</Option>
              <Option value="custom">自定义</Option>
              <Option value="tutorial">教程</Option>
            </Select>
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}

export default ConfigPanel
