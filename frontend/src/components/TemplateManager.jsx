import React, { useState, useEffect } from 'react'
import {
  Row,
  Col,
  Card,
  Button,
  List,
  Tag,
  Space,
  Typography,
  Modal,
  message,
  Popconfirm,
  Select,
  Divider,
} from 'antd'
import {
  LoadOutlined,
  DeleteOutlined,
  SaveOutlined,
  PlusOutlined,
  ExperimentOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'

import useSimulationStore from '../store'
import { templateAPI, simulationAPI } from '../services/api'

const { Title, Text, Paragraph } = Typography
const { Option } = Select

function TemplateManager() {
  const navigate = useNavigate()
  const {
    templates,
    setTemplates,
    loadTemplate,
    removeTemplate,
    currentConfig,
  } = useSimulationStore()

  const [loading, setLoading] = useState(false)
  const [selectedCategory, setSelectedCategory] = useState('all')
  const [previewModalVisible, setPreviewModalVisible] = useState(false)
  const [selectedTemplate, setSelectedTemplate] = useState(null)

  useEffect(() => {
    loadTemplates()
  }, [])

  const loadTemplates = async () => {
    setLoading(true)
    try {
      const response = await templateAPI.listTemplates()
      setTemplates(response.data)
    } catch (error) {
      console.error('Failed to load templates:', error)
      message.error('加载模板失败')
    } finally {
      setLoading(false)
    }
  }

  const handleLoadTemplate = (template) => {
    loadTemplate(template)
    message.success(`已加载模板: ${template.name}`)
    navigate('/config')
  }

  const handleDeleteTemplate = async (templateId) => {
    try {
      await templateAPI.deleteTemplate(templateId)
      removeTemplate(templateId)
      message.success('模板已删除')
    } catch (error) {
      message.error('删除失败: ' + (error.response?.data?.detail || error.message))
    }
  }

  const handleUseTemplate = (template) => {
    loadTemplate(template)
    message.success(`已加载模板: ${template.name}`)
    navigate('/')
  }

  const handlePreview = (template) => {
    setSelectedTemplate(template)
    setPreviewModalVisible(true)
  }

  const handleSaveCurrentConfig = async () => {
    Modal.confirm({
      title: '保存当前配置为模板',
      content: '确定要将当前配置保存为新模板吗？',
      onOk: async () => {
        navigate('/config')
      },
    })
  }

  const filteredTemplates =
    selectedCategory === 'all'
      ? templates
      : templates.filter((t) => t.category === selectedCategory)

  const categories = ['all', ...new Set(templates.map((t) => t.category))]

  const categoryLabels = {
    all: '全部',
    benchmark: '基准算例',
    custom: '自定义',
    tutorial: '教程',
  }

  const getCategoryColor = (category) => {
    switch (category) {
      case 'benchmark':
        return 'blue'
      case 'custom':
        return 'green'
      case 'tutorial':
        return 'orange'
      default:
        return 'default'
    }
  }

  return (
    <div>
      <Title level={4}>配置模板管理</Title>

      <Row gutter={[16, 16]}>
        <Col xs={24}>
          <Card
            extra={
              <Space>
                <Select
                  value={selectedCategory}
                  onChange={setSelectedCategory}
                  style={{ width: 150 }}
                >
                  {categories.map((cat) => (
                    <Option key={cat} value={cat}>
                      {categoryLabels[cat] || cat}
                    </Option>
                  ))}
                </Select>
                <Button
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={handleSaveCurrentConfig}
                >
                  保存当前配置
                </Button>
              </Space>
            }
          >
            <List
              grid={{ gutter: 16, xs: 1, sm: 2, md: 2, lg: 3, xl: 3, xxl: 4 }}
              dataSource={filteredTemplates}
              loading={loading}
              renderItem={(template) => (
                <List.Item>
                  <Card
                    hoverable
                    actions={[
                      <Button
                        type="text"
                        icon={<ExperimentOutlined />}
                        onClick={() => handleUseTemplate(template)}
                        key="use"
                      >
                        使用
                      </Button>,
                      <Button
                        type="text"
                        icon={<LoadOutlined />}
                        onClick={() => handleLoadTemplate(template)}
                        key="load"
                      >
                        编辑
                      </Button>,
                      <Popconfirm
                        title="确定删除此模板？"
                        onConfirm={() => handleDeleteTemplate(template.template_id)}
                        okText="确定"
                        cancelText="取消"
                        key="delete"
                      >
                        <Button type="text" danger icon={<DeleteOutlined />}>
                          删除
                        </Button>
                      </Popconfirm>,
                    ]}
                  >
                    <Card.Meta
                      title={
                        <Space>
                          <Text strong>{template.name}</Text>
                          <Tag color={getCategoryColor(template.category)}>
                            {categoryLabels[template.category] || template.category}
                          </Tag>
                        </Space>
                      }
                      description={
                        <div>
                          <Paragraph ellipsis={{ rows: 2 }} style={{ marginBottom: 8 }}>
                            {template.description}
                          </Paragraph>
                          <div style={{ fontSize: 12, color: '#888' }}>
                            <p>
                              密度: {template.config.fluid_params.density} kg/m³ | 粘度:{' '}
                              {template.config.fluid_params.viscosity} Pa·s
                            </p>
                            <p>
                              网格: {template.config.mesh_config.resolution}
                              x{template.config.mesh_config.resolution}
                              x{Math.floor(template.config.mesh_config.resolution / 2)}
                            </p>
                            <p>
                              边界条件: {template.config.boundary_conditions.length} 个
                            </p>
                          </div>
                          <Button
                            type="link"
                            size="small"
                            onClick={() => handlePreview(template)}
                            style={{ padding: 0, marginTop: 8 }}
                          >
                            查看详情 →
                          </Button>
                        </div>
                      }
                    />
                  </Card>
                </List.Item>
              )}
            />
          </Card>
        </Col>
      </Row>

      <Modal
        title="模板详情"
        open={previewModalVisible}
        onCancel={() => setPreviewModalVisible(false)}
        footer={[
          <Button key="close" onClick={() => setPreviewModalVisible(false)}>
            关闭
          </Button>,
          <Button
            key="use"
            type="primary"
            icon={<ExperimentOutlined />}
            onClick={() => {
              if (selectedTemplate) handleUseTemplate(selectedTemplate)
              setPreviewModalVisible(false)
            }}
          >
            使用此模板
          </Button>,
        ]}
        width={700}
      >
        {selectedTemplate && (
          <Space direction="vertical" style={{ width: '100%' }} size="middle">
            <div>
              <Text strong style={{ fontSize: 16 }}>
                {selectedTemplate.name}
              </Text>
              <Tag
                color={getCategoryColor(selectedTemplate.category)}
                style={{ marginLeft: 8 }}
              >
                {categoryLabels[selectedTemplate.category] || selectedTemplate.category}
              </Tag>
            </div>

            <Paragraph>{selectedTemplate.description}</Paragraph>

            <Divider />

            <Title level={5}>流体参数</Title>
            <Row gutter={16}>
              <Col span={8}>
                <Card size="small">
                  <Text type="secondary">密度</Text>
                  <br />
                  <Text strong>
                    {selectedTemplate.config.fluid_params.density} kg/m³
                  </Text>
                </Card>
              </Col>
              <Col span={8}>
                <Card size="small">
                  <Text type="secondary">粘度</Text>
                  <br />
                  <Text strong>
                    {selectedTemplate.config.fluid_params.viscosity} Pa·s
                  </Text>
                </Card>
              </Col>
              <Col span={8}>
                <Card size="small">
                  <Text type="secondary">初始压力</Text>
                  <br />
                  <Text strong>
                    {selectedTemplate.config.fluid_params.initial_pressure} Pa
                  </Text>
                </Card>
              </Col>
            </Row>

            <Title level={5} style={{ marginTop: 16 }}>
              网格配置
            </Title>
            <Row gutter={16}>
              <Col span={12}>
                <Card size="small">
                  <Text type="secondary">分辨率</Text>
                  <br />
                  <Text strong>
                    {selectedTemplate.config.mesh_config.resolution}
                    x{selectedTemplate.config.mesh_config.resolution}
                    x{Math.floor(selectedTemplate.config.mesh_config.resolution / 2)}
                  </Text>
                </Card>
              </Col>
              <Col span={12}>
                <Card size="small">
                  <Text type="secondary">计算域尺寸</Text>
                  <br />
                  <Text strong>
                    {selectedTemplate.config.mesh_config.domain_size.join(' x ')} m
                  </Text>
                </Card>
              </Col>
            </Row>

            <Title level={5} style={{ marginTop: 16 }}>
              求解器配置
            </Title>
            <Row gutter={16}>
              <Col span={8}>
                <Card size="small">
                  <Text type="secondary">求解器类型</Text>
                  <br />
                  <Text strong>
                    {selectedTemplate.config.solver_config.solver_type.toUpperCase()}
                  </Text>
                </Card>
              </Col>
              <Col span={8}>
                <Card size="small">
                  <Text type="secondary">时间步长</Text>
                  <br />
                  <Text strong>{selectedTemplate.config.solver_config.time_step} s</Text>
                </Card>
              </Col>
              <Col span={8}>
                <Card size="small">
                  <Text type="secondary">总仿真时间</Text>
                  <br />
                  <Text strong>{selectedTemplate.config.solver_config.total_time} s</Text>
                </Card>
              </Col>
            </Row>

            {selectedTemplate.config.boundary_conditions.length > 0 && (
              <>
                <Title level={5} style={{ marginTop: 16 }}>
                  边界条件
                </Title>
                <List
                  size="small"
                  dataSource={selectedTemplate.config.boundary_conditions}
                  renderItem={(bc) => (
                    <List.Item>
                      <Space>
                        <Text strong>{bc.name}</Text>
                        <Tag>{bc.type}</Tag>
                        <Tag color="green">{bc.boundary}</Tag>
                        {bc.velocity && (
                          <Text type="secondary">
                            速度: [{bc.velocity.join(', ')}]
                          </Text>
                        )}
                      </Space>
                    </List.Item>
                  )}
                />
              </>
            )}
          </Space>
        )}
      </Modal>
    </div>
  )
}

export default TemplateManager
