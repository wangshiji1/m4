import React, { useState } from 'react'
import { Layout, Menu, Typography, theme } from 'antd'
import {
  ExperimentOutlined,
  SettingOutlined,
  BarChartOutlined,
  DatabaseOutlined,
  AppstoreOutlined,
  CompareOutlined,
  ScanOutlined,
  ExportOutlined
} from '@ant-design/icons'
import { Routes, Route, Link, useLocation } from 'react-router-dom'

import SimulationPage from './components/SimulationPage.jsx'
import ConfigPanel from './components/ConfigPanel.jsx'
import Visualization from './components/Visualization.jsx'
import TemplateManager from './components/TemplateManager.jsx'
import SimulationCompare from './components/SimulationCompare.jsx'
import ParameterScan from './components/ParameterScan.jsx'

const { Header, Sider, Content } = Layout
const { Title } = Typography

const menuItems = [
  {
    key: '/',
    icon: <ExperimentOutlined />,
    label: <Link to="/">仿真工作台</Link>,
  },
  {
    key: '/config',
    icon: <SettingOutlined />,
    label: <Link to="/config">参数配置</Link>,
  },
  {
    key: '/visualization',
    icon: <AppstoreOutlined />,
    label: <Link to="/visualization">3D可视化</Link>,
  },
  {
    key: '/templates',
    icon: <DatabaseOutlined />,
    label: <Link to="/templates">配置模板</Link>,
  },
  {
    key: '/compare',
    icon: <CompareOutlined />,
    label: <Link to="/compare">仿真对比</Link>,
  },
  {
    key: '/scan',
    icon: <ScanOutlined />,
    label: <Link to="/scan">参数扫描</Link>,
  },
  {
    key: '/analysis',
    icon: <BarChartOutlined />,
    label: <Link to="/analysis">数据分析</Link>,
  },
]

function App() {
  const [collapsed, setCollapsed] = useState(false)
  const location = useLocation()
  const {
    token: { colorBgContainer, borderRadiusLG },
  } = theme.useToken()

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Header
        style={{
          display: 'flex',
          alignItems: 'center',
          background: 'linear-gradient(135deg, #1677ff 0%, #0050b3 100%)',
          padding: '0 24px',
        }}
      >
        <ExperimentOutlined
          style={{ color: 'white', fontSize: '28px', marginRight: '16px' }}
        />
        <Title level={3} style={{ color: 'white', margin: 0, flex: 1 }}>
          流体力学有限元仿真可视化平台
        </Title>
        <div style={{ color: 'white', fontSize: '14px' }}>
          Fluid Dynamics FEM Simulation Platform
        </div>
      </Header>

      <Layout>
        <Sider
          width={220}
          collapsible
          collapsed={collapsed}
          onCollapse={setCollapsed}
          style={{ background: colorBgContainer }}
        >
          <Menu
            mode="inline"
            selectedKeys={[location.pathname]}
            items={menuItems}
            style={{ height: '100%', borderRight: 0, paddingTop: '24px' }}
          />
        </Sider>

        <Layout style={{ padding: '24px' }}>
          <Content
            style={{
              padding: '24px',
              margin: 0,
              minHeight: 280,
              background: colorBgContainer,
              borderRadius: borderRadiusLG,
            }}
          >
            <Routes>
              <Route path="/" element={<SimulationPage />} />
              <Route path="/config" element={<ConfigPanel />} />
              <Route path="/visualization" element={<Visualization />} />
              <Route path="/templates" element={<TemplateManager />} />
              <Route path="/compare" element={<SimulationCompare />} />
              <Route path="/scan" element={<ParameterScan />} />
              <Route
                path="/analysis"
                element={
                  <div>
                    <Title level={4}>数据分析模块</Title>
                    <p>数据分析功能开发中...</p>
                  </div>
                }
              />
            </Routes>
          </Content>
        </Layout>
      </Layout>
    </Layout>
  )
}

export default App
