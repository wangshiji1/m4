import React, { useState, useEffect } from 'react'
import {
  Row, Col, Card, Select, Button, Typography, Space, Table, Tag,
  Progress, message, Spin, Statistic, Divider, Alert
} from 'antd'
import {
  CompareOutlined, ExportOutlined, ReloadOutlined, ArrowLeftOutlined
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'

import { simulationAPI } from '../services/api'
import useSimulationStore from '../store'

const { Title, Text } = Typography
const { Option } = Select

function SimulationCompare() {
  const navigate = useNavigate()
  const { simulations } = useSimulationStore()

  const [sim1Id, setSim1Id] = useState(null)
  const [sim2Id, setSim2Id] = useState(null)
  const [comparisonResult, setComparisonResult] = useState(null)
  const [loading, setLoading] = useState(false)

  const completedSims = simulations.filter(s =>
    s.status === 'completed' || s.status === 'partial'
  )

  const handleCompare = async () => {
    if (!sim1Id || !sim2Id) {
      message.warning('请选择两个仿真任务进行对比')
      return
    }

    if (sim1Id === sim2Id) {
      message.warning('请选择不同的仿真任务')
      return
    }

    setLoading(true)
    try {
      const response = await simulationAPI.compareSimulations(sim1Id, sim2Id)
      setComparisonResult(response.data)
      message.success('对比分析完成')
    } catch (error) {
      message.error('对比分析失败: ' + (error.response?.data?.detail || error.message))
    } finally {
      setLoading(false)
    }
  }

  const columns = [
    {
      title: '字段名称',
      dataIndex: 'field_name',
      key: 'field_name',
      render: (text) => <Tag color="blue">{text}</Tag>
    },
    {
      title: '最小差异',
      dataIndex: 'min_diff',
      key: 'min_diff',
      render: (val) => val.toExponential(3)
    },
    {
      title: '最大差异',
      dataIndex: 'max_diff',
      key: 'max_diff',
      render: (val) => val.toExponential(3)
    },
    {
      title: '平均差异',
      dataIndex: 'mean_diff',
      key: 'mean_diff',
      render: (val) => val.toExponential(3)
    },
    {
      title: 'RMS差异',
      dataIndex: 'rms_diff',
      key: 'rms_diff',
      render: (val) => val.toExponential(3)
    },
    {
      title: '相对误差 (%)',
      dataIndex: 'relative_error',
      key: 'relative_error',
      render: (val) => (
        <Space>
          <Progress
            percent={Math.min(val, 100)}
            size="small"
            status={val > 50 ? 'exception' : val > 20 ? 'warning' : 'success'}
          />
          <Text>{val.toFixed(2)}%</Text>
        </Space>
      )
    }
  ]

  return (
    <div>
      <Card
        title={
          <Space>
            <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/')} size="small">
              返回
            </Button>
            <CompareOutlined />
            <Title level={4} style={{ margin: 0 }}>仿真对比分析</Title>
          </Space>
        }
      >
        <Row gutter={[16, 16]}>
          <Col span={12}>
            <Card type="inner" title="仿真任务 1">
              <Select
                placeholder="选择仿真任务 1"
                style={{ width: '100%' }}
                value={sim1Id}
                onChange={setSim1Id}
                showSearch
              >
                {completedSims.map(sim => (
                  <Option key={sim.simulation_id} value={sim.simulation_id}>
                    {sim.config.name} ({sim.status === 'partial' ? '部分完成' : '已完成'})
                  </Option>
                ))}
              </Select>
              {sim1Id && (
                <div style={{ marginTop: 16 }}>
                  <Statistic
                    title="密度"
                    value={simulations.find(s => s.simulation_id === sim1Id)?.config.fluid_params.density}
                    suffix="kg/m³"
                  />
                  <Statistic
                    title="粘度"
                    value={simulations.find(s => s.simulation_id === sim1Id)?.config.fluid_params.viscosity}
                    suffix="Pa·s"
                  />
                </div>
              )}
            </Card>
          </Col>
          <Col span={12}>
            <Card type="inner" title="仿真任务 2">
              <Select
                placeholder="选择仿真任务 2"
                style={{ width: '100%' }}
                value={sim2Id}
                onChange={setSim2Id}
                showSearch
              >
                {completedSims.map(sim => (
                  <Option key={sim.simulation_id} value={sim.simulation_id}>
                    {sim.config.name} ({sim.status === 'partial' ? '部分完成' : '已完成'})
                  </Option>
                ))}
              </Select>
              {sim2Id && (
                <div style={{ marginTop: 16 }}>
                  <Statistic
                    title="密度"
                    value={simulations.find(s => s.simulation_id === sim2Id)?.config.fluid_params.density}
                    suffix="kg/m³"
                  />
                  <Statistic
                    title="粘度"
                    value={simulations.find(s => s.simulation_id === sim2Id)?.config.fluid_params.viscosity}
                    suffix="Pa·s"
                  />
                </div>
              )}
            </Card>
          </Col>
        </Row>

        <Divider />

        <Space style={{ marginBottom: 16 }}>
          <Button
            type="primary"
            icon={<CompareOutlined />}
            onClick={handleCompare}
            loading={loading}
            disabled={!sim1Id || !sim2Id}
          >
            开始对比
          </Button>
          <Button
            icon={<ReloadOutlined />}
            onClick={() => {
              setSim1Id(null)
              setSim2Id(null)
              setComparisonResult(null)
            }}
          >
            重置
          </Button>
        </Space>

        {loading && (
          <div style={{ textAlign: 'center', padding: 40 }}>
            <Spin size="large" tip="正在计算流场差异..." />
          </div>
        )}

        {comparisonResult && (
          <>
            <Alert
              message="对比分析完成"
              description={
                <Space>
                  <Text>比较时间步: {comparisonResult.timestep.toFixed(4)}s</Text>
                  <Text>|</Text>
                  <Text>比较字段数: {comparisonResult.field_differences.length}</Text>
                </Space>
              }
              type="success"
              showIcon
              style={{ marginBottom: 16 }}
            />

            <Card title="字段差异详情" size="small">
              <Table
                columns={columns}
                dataSource={comparisonResult.field_differences}
                pagination={false}
                size="small"
              />
            </Card>

            <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
              <Col span={12}>
                <Card title="仿真 1 信息" size="small">
                  <Statistic title="名称" value={comparisonResult.summary.simulation_1.name} />
                  <Statistic
                    title="密度"
                    value={comparisonResult.summary.simulation_1.density}
                    suffix="kg/m³"
                  />
                  <Statistic
                    title="粘度"
                    value={comparisonResult.summary.simulation_1.viscosity}
                    suffix="Pa·s"
                  />
                </Card>
              </Col>
              <Col span={12}>
                <Card title="仿真 2 信息" size="small">
                  <Statistic title="名称" value={comparisonResult.summary.simulation_2.name} />
                  <Statistic
                    title="密度"
                    value={comparisonResult.summary.simulation_2.density}
                    suffix="kg/m³"
                  />
                  <Statistic
                    title="粘度"
                    value={comparisonResult.summary.simulation_2.viscosity}
                    suffix="Pa·s"
                  />
                </Card>
              </Col>
            </Row>
          </>
        )}
      </Card>
    </div>
  )
}

export default SimulationCompare
