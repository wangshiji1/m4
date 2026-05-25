import React, { useState, useEffect } from 'react'
import {
  Row,
  Col,
  Card,
  Button,
  Table,
  Tag,
  Space,
  Typography,
  Progress,
  Modal,
  message,
  Popconfirm,
} from 'antd'
import {
  PlayCircleOutlined,
  ReloadOutlined,
  DeleteOutlined,
  EyeOutlined,
  SettingOutlined,
  PlusOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'

import useSimulationStore from '../store'
import { simulationAPI } from '../services/api'

const { Title, Text } = Typography

const statusMap = {
  created: { color: 'default', text: '已创建' },
  running: { color: 'processing', text: '运行中' },
  completed: { color: 'success', text: '已完成' },
  failed: { color: 'error', text: '失败' },
}

function SimulationPage() {
  const navigate = useNavigate()
  const {
    simulations,
    setSimulations,
    addSimulation,
    currentConfig,
    updateSimulation,
    setCurrentSimulation,
  } = useSimulationStore()

  const [loading, setLoading] = useState(false)
  const [selectedSimulation, setSelectedSimulation] = useState(null)
  const [statusCheckInterval, setStatusCheckInterval] = useState(null)

  useEffect(() => {
    loadSimulations()

    const interval = setInterval(loadSimulations, 3000)
    setStatusCheckInterval(interval)

    return () => {
      if (interval) clearInterval(interval)
    }
  }, [])

  const loadSimulations = async () => {
    try {
      const response = await simulationAPI.listSimulations()
      setSimulations(response.data)

      response.data.forEach((sim) => {
        if (sim.status === 'running') {
          updateSimulationStatus(sim.simulation_id)
        }
      })
    } catch (error) {
      console.error('Failed to load simulations:', error)
    }
  }

  const updateSimulationStatus = async (simulationId) => {
    try {
      const response = await simulationAPI.getSimulationStatus(simulationId)
      updateSimulation(simulationId, {
        timesteps: [...Array(response.data.progress).keys()],
        status: response.data.status,
      })
    } catch (error) {
      console.error('Failed to update status:', error)
    }
  }

  const handleCreateSimulation = async () => {
    setLoading(true)
    try {
      const response = await simulationAPI.createSimulation(currentConfig)
      addSimulation(response.data)
      message.success('仿真任务已创建，开始执行...')

      setTimeout(() => loadSimulations(), 1000)
    } catch (error) {
      message.error('创建仿真任务失败: ' + (error.response?.data?.detail || error.message))
    } finally {
      setLoading(false)
    }
  }

  const handleDeleteSimulation = async (simulationId) => {
    try {
      await simulationAPI.deleteSimulation(simulationId)
      loadSimulations()
      message.success('仿真任务已删除')
    } catch (error) {
      message.error('删除失败: ' + (error.response?.data?.detail || error.message))
    }
  }

  const handleViewSimulation = (simulation) => {
    setCurrentSimulation(simulation)
    if (simulation.status === 'completed') {
      navigate('/visualization', { state: { simulation } })
    } else {
      Modal.info({
        title: '仿真进行中',
        content: `当前仿真状态: ${statusMap[simulation.status].text}，请等待完成后再查看可视化结果。`,
      })
    }
  }

  const handleConfigure = () => {
    navigate('/config')
  }

  const getProgress = (simulation) => {
    if (!simulation.timesteps || simulation.timesteps.length === 0) return 0
    const total = Math.ceil(
      simulation.config.solver_config.total_time /
        simulation.config.solver_config.time_step
    )
    return Math.min(100, Math.round((simulation.timesteps.length / total) * 100))
  }

  const columns = [
    {
      title: '仿真名称',
      dataIndex: 'config',
      key: 'name',
      render: (config) => <Text strong>{config.name}</Text>,
    },
    {
      title: '求解器',
      dataIndex: ['config', 'solver_config', 'solver_type'],
      key: 'solver',
      render: (type) => <Tag color="blue">{type.toUpperCase()}</Tag>,
    },
    {
      title: '网格分辨率',
      dataIndex: ['config', 'mesh_config', 'resolution'],
      key: 'resolution',
      render: (res) => `${res}x${res}x${Math.floor(res / 2)}`,
    },
    {
      title: '进度',
      key: 'progress',
      render: (_, record) => (
        <Progress
          percent={getProgress(record)}
          size="small"
          status={record.status === 'failed' ? 'exception' : 'active'}
        />
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      render: (status) => (
        <Tag color={statusMap[status]?.color || 'default'}>
          {statusMap[status]?.text || status}
        </Tag>
      ),
    },
    {
      title: '创建时间',
      dataIndex: 'created_at',
      key: 'created_at',
      render: (time) => new Date(time).toLocaleString(),
    },
    {
      title: '操作',
      key: 'actions',
      render: (_, record) => (
        <Space>
          <Button
            type="link"
            icon={<EyeOutlined />}
            onClick={() => handleViewSimulation(record)}
            disabled={record.status === 'created'}
          >
            查看
          </Button>
          <Popconfirm
            title="确定删除此仿真任务？"
            onConfirm={() => handleDeleteSimulation(record.simulation_id)}
            okText="确定"
            cancelText="取消"
          >
            <Button type="link" danger icon={<DeleteOutlined />}>
              删除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ]

  const stats = [
    {
      label: '总仿真任务',
      value: simulations.length,
      color: '#1677ff',
    },
    {
      label: '运行中',
      value: simulations.filter((s) => s.status === 'running').length,
      color: '#faad14',
    },
    {
      label: '已完成',
      value: simulations.filter((s) => s.status === 'completed').length,
      color: '#52c41a',
    },
    {
      label: '失败',
      value: simulations.filter((s) => s.status === 'failed').length,
      color: '#ff4d4f',
    },
  ]

  return (
    <div>
      <Title level={4}>仿真工作台</Title>

      <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
        {stats.map((stat, index) => (
          <Col xs={12} sm={6} key={index}>
            <Card>
              <div className="stat-card">
                <div className="value" style={{ color: stat.color }}>
                  {stat.value}
                </div>
                <div className="label">{stat.label}</div>
              </div>
            </Card>
          </Col>
        ))}
      </Row>

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={16}>
          <Card
            title="仿真任务列表"
            extra={
              <Button icon={<ReloadOutlined />} onClick={loadSimulations} size="small">
                刷新
              </Button>
            }
          >
            <Table
              columns={columns}
              dataSource={simulations}
              rowKey="simulation_id"
              loading={loading}
              pagination={{ pageSize: 10 }}
            />
          </Card>
        </Col>

        <Col xs={24} lg={8}>
          <Card title="快捷操作">
            <Space direction="vertical" style={{ width: '100%' }} size="large">
              <Button
                type="primary"
                icon={<PlayCircleOutlined />}
                size="large"
                onClick={handleCreateSimulation}
                loading={loading}
                block
              >
                开始新仿真
              </Button>

              <Button
                icon={<SettingOutlined />}
                size="large"
                onClick={handleConfigure}
                block
              >
                配置仿真参数
              </Button>

              <Button
                icon={<PlusOutlined />}
                size="large"
                onClick={() => navigate('/templates')}
                block
              >
                使用配置模板
              </Button>
            </Space>

            <div style={{ marginTop: 24 }}>
              <Text strong>当前配置:</Text>
              <div style={{ marginTop: 8, fontSize: 12, color: '#666' }}>
                <p>密度: {currentConfig.fluid_params.density} kg/m³</p>
                <p>粘度: {currentConfig.fluid_params.viscosity} Pa·s</p>
                <p>
                  网格: {currentConfig.mesh_config.resolution}
                  x{currentConfig.mesh_config.resolution}
                  x{Math.floor(currentConfig.mesh_config.resolution / 2)}
                </p>
                <p>
                  总时间: {currentConfig.solver_config.total_time}s, 步长:{' '}
                  {currentConfig.solver_config.time_step}s
                </p>
              </div>
            </div>
          </Card>

          <Card title="算法说明" style={{ marginTop: 16 }}>
            <div style={{ fontSize: 12, color: '#666', lineHeight: 1.8 }}>
              <p>
                <strong>纳维-斯托克斯方程:</strong>
              </p>
              <p>ρ(∂u/∂t + u·∇u) = -∇p + μ∇²u + f</p>
              <p>∇·u = 0</p>
              <p style={{ marginTop: 8 }}>
                采用 Chorin 投影法分步求解，先计算预测速度，再通过求解 Poisson
                方程获得压力，最后校正速度场。
              </p>
            </div>
          </Card>
        </Col>
      </Row>
    </div>
  )
}

export default SimulationPage
