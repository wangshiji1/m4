import React, { useState, useEffect } from 'react'
import {
  Row, Col, Card, Form, Input, InputNumber, Select, Button, Typography,
  Space, Table, Tag, Progress, message, Spin, Tabs, Statistic, Divider,
  Slider, Alert, List, Badge
} from 'antd'
import {
  ScanOutlined, PlayCircleOutlined, PlusOutlined, DeleteOutlined,
  ReloadOutlined, ArrowLeftOutlined, LineChartOutlined
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'

import { parameterScanAPI, templateAPI } from '../services/api'
import useSimulationStore from '../store'

const { Title, Text, Paragraph } = Typography
const { Option } = Select
const { TextArea } = Input

const defaultScanParameters = [
  {
    name: 'density',
    path: 'fluid_params.density',
    values: [800, 1000, 1200]
  },
  {
    name: 'viscosity',
    path: 'fluid_params.viscosity',
    values: [0.0001, 0.001, 0.01]
  }
]

function ParameterScan() {
  const navigate = useNavigate()
  const [form] = Form.useForm()
  const { templates, simulations } = useSimulationStore()

  const [scanParameters, setScanParameters] = useState(defaultScanParameters)
  const [selectedTemplate, setSelectedTemplate] = useState(null)
  const [baseConfig, setBaseConfig] = useState(null)
  const [scanResults, setScanResults] = useState(null)
  const [loading, setLoading] = useState(false)
  const [activeScans, setActiveScans] = useState([])

  useEffect(() => {
    loadTemplates()
    loadActiveScans()
  }, [])

  const loadTemplates = async () => {
    try {
      const response = await templateAPI.listTemplates()
    } catch (error) {
      console.error('Failed to load templates:', error)
    }
  }

  const loadActiveScans = async () => {
    try {
      const response = await parameterScanAPI.listScans()
      setActiveScans(response.data)
    } catch (error) {
      console.error('Failed to load scans:', error)
    }
  }

  const handleTemplateSelect = (templateId) => {
    const template = templates.find(t => t.template_id === templateId)
    if (template) {
      setSelectedTemplate(template)
      setBaseConfig(template.config)
      message.success(`已选择模板: ${template.name}`)
    }
  }

  const addParameter = () => {
    setScanParameters([
      ...scanParameters,
      { name: '', path: '', values: [] }
    ])
  }

  const removeParameter = (index) => {
    const newParams = [...scanParameters]
    newParams.splice(index, 1)
    setScanParameters(newParams)
  }

  const updateParameter = (index, field, value) => {
    const newParams = [...scanParameters]
    newParams[index][field] = value
    setScanParameters(newParams)
  }

  const parseValues = (valuesStr) => {
    try {
      return JSON.parse(valuesStr)
    } catch {
      return valuesStr.split(',').map(v => parseFloat(v.trim())).filter(v => !isNaN(v))
    }
  }

  const handleStartScan = async () => {
    if (!baseConfig) {
      message.warning('请先选择基础配置模板')
      return
    }

    const validParams = scanParameters.filter(p => p.name && p.path && p.values.length > 0)
    if (validParams.length === 0) {
      message.warning('请至少配置一个扫描参数')
      return
    }

    setLoading(true)
    try {
      const scanRequest = {
        base_config: baseConfig,
        scan_parameters: validParams.map(p => ({
          ...p,
          values: parseValues(p.values)
        })),
        run_parallel: false
      }

      const response = await parameterScanAPI.createScan(scanRequest)
      message.success(`参数扫描已启动: ${response.data.scan_id}`)

      const interval = setInterval(async () => {
        try {
          const scan = await parameterScanAPI.getScan(response.data.scan_id)
          if (scan.data.status === 'completed') {
            setScanResults(scan.data)
            clearInterval(interval)
            message.success('参数扫描完成！')
          } else if (scan.data.status === 'failed') {
            clearInterval(interval)
            message.error('参数扫描失败')
          }
          loadActiveScans()
        } catch (error) {
          console.error('Failed to check scan status:', error)
        }
      }, 5000)

    } catch (error) {
      message.error('启动参数扫描失败: ' + (error.response?.data?.detail || error.message))
    } finally {
      setLoading(false)
    }
  }

  const parameterColumns = [
    {
      title: '参数名称',
      dataIndex: 'name',
      key: 'name',
      render: (text, record, index) => (
        <Input
          placeholder="参数名称"
          value={text}
          onChange={(e) => updateParameter(index, 'name', e.target.value)}
        />
      )
    },
    {
      title: '配置路径',
      dataIndex: 'path',
      key: 'path',
      render: (text, record, index) => (
        <Input
          placeholder="如: fluid_params.density"
          value={text}
          onChange={(e) => updateParameter(index, 'path', e.target.value)}
        />
      )
    },
    {
      title: '扫描值 (JSON数组)',
      dataIndex: 'values',
      key: 'values',
      render: (text, record, index) => (
        <Input
          placeholder='如: [800, 1000, 1200]'
          value={text}
          onChange={(e) => updateParameter(index, 'values', e.target.value)}
        />
      )
    },
    {
      title: '操作',
      key: 'action',
      render: (_, record, index) => (
        <Button
          type="text"
          danger
          icon={<DeleteOutlined />}
          onClick={() => removeParameter(index)}
        />
      )
    }
  ]

  const resultColumns = [
    {
      title: '仿真ID',
      dataIndex: 'simulation_id',
      key: 'simulation_id',
      render: (text) => <Tag>{text.slice(0, 8)}...</Tag>
    },
    {
      title: '配置名称',
      dataIndex: 'config_name',
      key: 'config_name'
    },
    {
      title: '状态',
      dataIndex: 'status',
      key: 'status',
      render: (status) => {
        const colorMap = {
          completed: 'green',
          running: 'blue',
          pending: 'orange',
          partial: 'orange',
          failed: 'red'
        }
        return <Tag color={colorMap[status]}>{status}</Tag>
      }
    },
    {
      title: '参数值',
      dataIndex: 'parameters',
      key: 'parameters',
      render: (params) => (
        <Space size={4}>
          {Object.entries(params).map(([key, value]) => (
            <Tag key={key}>{key}: {value}</Tag>
          ))}
        </Space>
      )
    },
    {
      title: '平均速度 (m/s)',
      dataIndex: 'mean_velocity',
      key: 'mean_velocity',
      render: (val) => val ? val.toFixed(6) : '-'
    },
    {
      title: '压力差 (Pa)',
      dataIndex: 'pressure_drop',
      key: 'pressure_drop',
      render: (val) => val ? val.toFixed(2) : '-'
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
            <ScanOutlined />
            <Title level={4} style={{ margin: 0 }}>参数扫描分析</Title>
          </Space>
        }
      >
        <Tabs
          defaultActiveKey="config"
          items={[
            {
              key: 'config',
              label: '扫描配置',
              children: (
                <>
                  <Row gutter={[16, 16]}>
                    <Col span={12}>
                      <Card title="基础配置" type="inner">
                        <Form form={form} layout="vertical">
                          <Form.Item label="选择配置模板">
                            <Select
                              placeholder="选择一个仿真模板作为基础配置"
                              showSearch
                              value={selectedTemplate?.template_id}
                              onChange={handleTemplateSelect}
                              style={{ width: '100%' }}
                            >
                              {templates.map(template => (
                                <Option key={template.template_id} value={template.template_id}>
                                  {template.name} - {template.description}
                                </Option>
                              ))}
                            </Select>
                          </Form.Item>

                          {baseConfig && (
                            <>
                              <Divider />
                              <Alert
                                message="当前基础配置"
                                description={
                                  <Space direction="vertical">
                                    <Text>密度: {baseConfig.fluid_params.density} kg/m³</Text>
                                    <Text>粘度: {baseConfig.fluid_params.viscosity} Pa·s</Text>
                                    <Text>网格分辨率: {baseConfig.mesh_config.resolution}</Text>
                                    <Text>时间步长: {baseConfig.solver_config.time_step} s</Text>
                                  </Space>
                                }
                                type="info"
                                showIcon
                              />
                            </>
                          )}
                        </Form>
                      </Card>
                    </Col>

                    <Col span={12}>
                      <Card title="扫描参数" type="inner">
                        <Table
                          columns={parameterColumns}
                          dataSource={scanParameters}
                          pagination={false}
                          size="small"
                          rowKey={(record, index) => index}
                        />
                        <Button
                          type="dashed"
                          icon={<PlusOutlined />}
                          onClick={addParameter}
                          style={{ width: '100%', marginTop: 8 }}
                        >
                          添加扫描参数
                        </Button>
                      </Card>
                    </Col>
                  </Row>

                  <Divider />

                  <Card title="扫描预览" type="inner">
                    <Space direction="vertical">
                      <Text>
                        将执行 <Tag color="blue">{scanParameters.reduce((acc, p) => acc * (parseValues(p.values).length || 1), 1)}</Tag> 组仿真
                      </Text>
                      <Paragraph type="secondary">
                        参数组合: {scanParameters.map(p => `${p.name || '?'}×${parseValues(p.values).length}`).join(' × ')}
                      </Paragraph>
                    </Space>
                  </Card>

                  <Divider />

                  <Space>
                    <Button
                      type="primary"
                      icon={<PlayCircleOutlined />}
                      onClick={handleStartScan}
                      loading={loading}
                      disabled={!baseConfig || scanParameters.length === 0}
                    >
                      开始参数扫描
                    </Button>
                    <Button
                      icon={<ReloadOutlined />}
                      onClick={() => {
                        setScanParameters(defaultScanParameters)
                        setSelectedTemplate(null)
                        setBaseConfig(null)
                      }}
                    >
                      重置
                    </Button>
                  </Space>
                </>
              )
            },
            {
              key: 'results',
              label: '扫描结果',
              children: (
                <>
                  {scanResults ? (
                    <>
                      <Alert
                        message="扫描完成"
                        description={`已完成 ${scanResults.results_summary.length} 组仿真，扫描参数: ${scanResults.parameters_scanned.join(', ')}`}
                        type="success"
                        showIcon
                        style={{ marginBottom: 16 }}
                      />

                      <Card title="仿真结果汇总" type="inner">
                        <Table
                          columns={resultColumns}
                          dataSource={scanResults.results_summary}
                          pagination={false}
                          size="small"
                        />
                      </Card>

                      {Object.keys(scanResults.sensitivity_analysis).length > 0 && (
                        <>
                          <Divider />
                          <Card
                            title={<Space><LineChartOutlined /><Text>敏感性分析</Text></Space>}
                            type="inner"
                          >
                            <Row gutter={[16, 16]}>
                              {Object.entries(scanResults.sensitivity_analysis).map(([param, analysis]) => (
                                <Col span={12} key={param}>
                                  <Card size="small" title={`${param} 敏感性`}>
                                    <Statistic
                                      title="速度相关系数"
                                      value={analysis.velocity_correlation?.toFixed(4)}
                                      valueStyle={{ color: analysis.velocity_correlation > 0.5 ? '#cf1322' : '#3f8600' }}
                                    />
                                    <Statistic
                                      title="压力相关系数"
                                      value={analysis.pressure_correlation?.toFixed(4)}
                                      valueStyle={{ color: analysis.pressure_correlation > 0.5 ? '#cf1322' : '#3f8600' }}
                                    />
                                    <Statistic
                                      title="平均速度"
                                      value={analysis.mean_velocity?.toFixed(6)}
                                      suffix="m/s"
                                    />
                                    <Statistic
                                      title="平均压力差"
                                      value={analysis.mean_pressure_drop?.toFixed(2)}
                                      suffix="Pa"
                                    />
                                  </Card>
                                </Col>
                              ))}
                            </Row>
                          </Card>
                        </>
                      )}
                    </>
                  ) : (
                    <div style={{ textAlign: 'center', padding: 40 }}>
                      <Text type="secondary">暂无扫描结果，请先配置并执行参数扫描</Text>
                    </div>
                  )}
                </>
              )
            },
            {
              key: 'history',
              label: '历史扫描',
              children: (
                <Card title="扫描任务列表" type="inner">
                  {activeScans.length > 0 ? (
                    <List
                      dataSource={activeScans}
                      renderItem={(item) => (
                        <List.Item
                          actions={[
                            <Button
                              size="small"
                              onClick={() => parameterScanAPI.getScan(item.scan_id).then(res => setScanResults(res.data))}
                            >
                              查看详情
                            </Button>
                          ]}
                        >
                          <List.Item.Meta
                            title={
                              <Space>
                                <Badge
                                  status={item.status === 'completed' ? 'success' : item.status === 'running' ? 'processing' : 'default'}
                                />
                                <Text strong>{item.scan_id.slice(0, 12)}...</Text>
                                <Tag>{item.base_config_name}</Tag>
                              </Space>
                            }
                            description={
                              <Space>
                                <Text>参数: {item.parameters_scanned.join(', ')}</Text>
                                <Text>|</Text>
                                <Text>仿真数: {item.simulations?.length || 0}</Text>
                                <Text>|</Text>
                                <Text>创建时间: {item.created_at}</Text>
                              </Space>
                            }
                          />
                        </List.Item>
                      )}
                    />
                  ) : (
                    <div style={{ textAlign: 'center', padding: 20 }}>
                      <Text type="secondary">暂无历史扫描任务</Text>
                    </div>
                  )}
                </Card>
              )
            }
          ]}
        />
      </Card>
    </div>
  )
}

export default ParameterScan
