import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import {
  Row,
  Col,
  Card,
  Button,
  Select,
  Slider,
  Switch,
  Typography,
  Space,
  Spin,
  message,
  Tag,
  InputNumber,
  Progress,
  Divider,
  Alert,
} from 'antd'
import {
  PlayCircleOutlined,
  PauseCircleOutlined,
  ReloadOutlined,
  SettingOutlined,
  ArrowLeftOutlined,
  DownOutlined,
  UpOutlined,
  ExperimentOutlined,
  ExportOutlined,
} from '@ant-design/icons'
import { useNavigate, useLocation } from 'react-router-dom'
import { Canvas, useThree } from '@react-three/fiber'
import { OrbitControls, PerspectiveCamera, Grid, AxesHelper } from '@react-three/drei'
import * as THREE from 'three'

import useSimulationStore from '../store'
import { simulationAPI } from '../services/api'

const { Title, Text } = Typography
const { Option } = Select

const colormaps = {
  viridis: (t) => {
    const colors = [
      [0.267, 0.004, 0.329],
      [0.283, 0.141, 0.458],
      [0.254, 0.265, 0.530],
      [0.207, 0.372, 0.553],
      [0.164, 0.471, 0.558],
      [0.128, 0.567, 0.551],
      [0.135, 0.659, 0.518],
      [0.267, 0.749, 0.441],
      [0.478, 0.821, 0.318],
      [0.741, 0.873, 0.150],
      [0.993, 0.906, 0.144],
    ]
    const idx = Math.min(Math.floor(t * (colors.length - 1)), colors.length - 2)
    const frac = t * (colors.length - 1) - idx
    const c1 = colors[idx]
    const c2 = colors[idx + 1]
    return [
      c1[0] + (c2[0] - c1[0]) * frac,
      c1[1] + (c2[1] - c1[1]) * frac,
      c1[2] + (c2[2] - c1[2]) * frac,
    ]
  },
  rainbow: (t) => {
    const h = t * 360
    const s = 1, l = 0.5
    const c = (1 - Math.abs(2 * l - 1)) * s
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
    const m = l - c / 2
    let r, g, b
    if (h < 60) { r = c; g = x; b = 0 }
    else if (h < 120) { r = x; g = c; b = 0 }
    else if (h < 180) { r = 0; g = c; b = x }
    else if (h < 240) { r = 0; g = x; b = c }
    else if (h < 300) { r = x; g = 0; b = c }
    else { r = c; g = 0; b = x }
    return [r + m, g + m, b + m]
  },
  coolwarm: (t) => {
    if (t < 0.5) {
      return [0, 0.5 * (1 - 2 * t), 1 - 2 * t * 0.5]
    } else {
      return [(2 * t - 1) * 0.8 + 0.2, (1 - (2 * t - 1)) * 0.3, 0]
    }
  },
}

const MAX_ARROWS = 5000
const MAX_GLYPHS = 2000

function quantile(arr, q) {
  const sorted = [...arr].sort((a, b) => a - b)
  const pos = (sorted.length - 1) * q
  const lower = Math.floor(pos)
  const upper = Math.ceil(pos)
  if (lower === upper) return sorted[lower]
  const fraction = pos - lower
  return sorted[lower] + (sorted[upper] - sorted[lower]) * fraction
}

function InstancedArrows({ arrows, showOnlyVisible = true }) {
  const arrowMeshRef = useRef()
  const coneMeshRef = useRef()
  const dummy = useMemo(() => new THREE.Object3D(), [])
  const { camera } = useThree()
  const frustum = useMemo(() => new THREE.Frustum(), [])
  const projScreenMatrix = useMemo(() => new THREE.Matrix4(), [])

  const { positions, directions, colors, scales } = useMemo(() => {
    const positions = new Float32Array(arrows.length * 3)
    const directions = new Float32Array(arrows.length * 3)
    const colors = new Float32Array(arrows.length * 3)
    const scales = new Float32Array(arrows.length)

    for (let i = 0; i < arrows.length; i++) {
      const arrow = arrows[i]
      positions[i * 3] = arrow.position[0]
      positions[i * 3 + 1] = arrow.position[1]
      positions[i * 3 + 2] = arrow.position[2]
      directions[i * 3] = arrow.direction[0]
      directions[i * 3 + 1] = arrow.direction[1]
      directions[i * 3 + 2] = arrow.direction[2]
      colors[i * 3] = arrow.color[0]
      colors[i * 3 + 1] = arrow.color[1]
      colors[i * 3 + 2] = arrow.color[2]
      scales[i] = arrow.length
    }

    return { positions, directions, colors, scales }
  }, [arrows])

  const visibleCount = useMemo(() => {
    if (!showOnlyVisible || !camera) return arrows.length

    projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    frustum.setFromProjectionMatrix(projScreenMatrix)

    let count = 0
    const tempVec = new THREE.Vector3()

    for (let i = 0; i < arrows.length; i++) {
      tempVec.set(
        positions[i * 3],
        positions[i * 3 + 1],
        positions[i * 3 + 2]
      )
      if (frustum.containsPoint(tempVec)) {
        count++
      }
    }

    return Math.min(count, MAX_ARROWS)
  }, [arrows, camera, positions, showOnlyVisible, frustum, projScreenMatrix])

  useEffect(() => {
    if (!arrowMeshRef.current || !coneMeshRef.current) return

    const arrowColor = new THREE.Color()
    const coneColor = new THREE.Color()
    const up = new THREE.Vector3(0, 1, 0)
    const quaternion = new THREE.Quaternion()

    const count = showOnlyVisible ? visibleCount : Math.min(arrows.length, MAX_ARROWS)

    for (let i = 0; i < count; i++) {
      const idx = showOnlyVisible ? i : i

      const scale = scales[idx]
      const dir = new THREE.Vector3(
        directions[idx * 3],
        directions[idx * 3 + 1],
        directions[idx * 3 + 2]
      )

      quaternion.setFromUnitVectors(up, dir)

      dummy.position.set(
        positions[idx * 3],
        positions[idx * 3 + 1],
        positions[idx * 3 + 2]
      )
      dummy.quaternion.copy(quaternion)
      dummy.scale.set(1, scale, 1)
      dummy.updateMatrix()

      arrowMeshRef.current.setMatrixAt(i, dummy.matrix)
      arrowColor.setRGB(colors[idx * 3], colors[idx * 3 + 1], colors[idx * 3 + 2])
      arrowMeshRef.current.setColorAt(i, arrowColor)

      dummy.position.y += scale / 2
      dummy.updateMatrix()

      coneMeshRef.current.setMatrixAt(i, dummy.matrix)
      coneColor.setRGB(colors[idx * 3], colors[idx * 3 + 1], colors[idx * 3 + 2])
      coneMeshRef.current.setColorAt(i, coneColor)
    }

    arrowMeshRef.current.count = count
    coneMeshRef.current.count = count
    arrowMeshRef.current.instanceMatrix.needsUpdate = true
    coneMeshRef.current.instanceMatrix.needsUpdate = true

    if (arrowMeshRef.current.instanceColor) {
      arrowMeshRef.current.instanceColor.needsUpdate = true
    }
    if (coneMeshRef.current.instanceColor) {
      coneMeshRef.current.instanceColor.needsUpdate = true
    }
  }, [arrows, visibleCount, showOnlyVisible, positions, directions, colors, scales])

  if (arrows.length === 0) return null

  return (
    <group>
      <instancedMesh
        ref={arrowMeshRef}
        args={[null, null, Math.min(arrows.length, MAX_ARROWS)]}
        frustumCulled={true}
      >
        <cylinderGeometry args={[0.002, 0.002, 1, 6]} />
        <meshBasicMaterial vertexColors transparent opacity={0.8} />
      </instancedMesh>
      <instancedMesh
        ref={coneMeshRef}
        args={[null, null, Math.min(arrows.length, MAX_ARROWS)]}
        frustumCulled={true}
      >
        <coneGeometry args={[0.006, 0.02, 6]} />
        <meshBasicMaterial vertexColors />
      </instancedMesh>
    </group>
  )
}

function VelocityVectors({ data, settings }) {
  const { showVelocity, velocityScale, glyphDensity, colormap, currentTimestep } = settings

  const arrows = useMemo(() => {
    if (!data || !showVelocity) return []

    const { velocity, coordinates, importance } = data.fields
    if (!velocity || !coordinates) return []

    const velData = velocity.data[currentTimestep] || velocity.data[0]
    const coordData = coordinates.data[0]
    const importanceData = importance?.data?.[0]

    const nx = velocity.shape[1]
    const ny = velocity.shape[2]
    const nz = velocity.shape[3]

    const step = Math.max(1, Math.floor(nx / glyphDensity))

    let maxSpeed = 0
    const tempArrows = []
    const importanceValues = []

    for (let i = 0; i < nx; i += step) {
      for (let j = 0; j < ny; j += step) {
        for (let k = 0; k < nz; k += step) {
          const vx = velData[0][i][j][k]
          const vy = velData[1][i][j][k]
          const vz = velData[2][i][j][k]
          const speed = Math.sqrt(vx * vx + vy * vy + vz * vz)

          if (speed < 1e-8) continue

          maxSpeed = Math.max(maxSpeed, speed)

          const imp = importanceData ? importanceData[i][j][k] : 0.5

          tempArrows.push({
            idx: [i, j, k],
            vx, vy, vz, speed, imp
          })
          importanceValues.push(imp)
        }
      }
    }

    if (tempArrows.length > MAX_GLYPHS && importanceData) {
      const threshold = quantile(importanceValues, 1 - MAX_GLYPHS / tempArrows.length)
      const filtered = tempArrows.filter(a => a.imp >= threshold)

      if (filtered.length > MAX_GLYPHS) {
        const sorted = filtered.sort((a, b) => b.imp - a.imp)
        tempArrows.length = 0
        tempArrows.push(...sorted.slice(0, MAX_GLYPHS))
      }
    } else if (tempArrows.length > MAX_GLYPHS * 2) {
      const stride = Math.ceil(tempArrows.length / MAX_GLYPHS)
      const filtered = []
      for (let i = 0; i < tempArrows.length; i += stride) {
        filtered.push(tempArrows[i])
      }
      tempArrows.length = 0
      tempArrows.push(...filtered)
    }

    const finalArrows = []
    for (const arrow of tempArrows) {
      const [i, j, k] = arrow.idx
      const x = coordData[0][i][j][k]
      const y = coordData[1][i][j][k]
      const z = coordData[2][i][j][k]

      const normalizedSpeed = arrow.speed / (maxSpeed || 1)
      const color = colormaps[colormap](normalizedSpeed)
      const length = arrow.speed * velocityScale * 0.5

      finalArrows.push({
        position: [x, y, z],
        direction: [arrow.vx / arrow.speed, arrow.vy / arrow.speed, arrow.vz / arrow.speed],
        length,
        color,
      })
    }

    return finalArrows
  }, [data, showVelocity, velocityScale, glyphDensity, colormap, currentTimestep])

  return <InstancedArrows arrows={arrows} />
}

function PressureSlice({ data, settings }) {
  const meshRef = useRef()
  const { showPressure, slicePosition, sliceAxis, colormap, currentTimestep } = settings

  const { geometry, minVal, maxVal } = useMemo(() => {
    if (!data || !showPressure) return { geometry: null, minVal: 0, maxVal: 1 }

    const { pressure, coordinates } = data.fields
    if (!pressure || !coordinates) return { geometry: null, minVal: 0, maxVal: 1 }

    const pressData = pressure.data[currentTimestep] || pressure.data[0]
    const coordData = coordinates.data[0]

    const nx = pressure.shape[1]
    const ny = pressure.shape[2]
    const nz = pressure.shape[3]

    let sliceIdx, width, height
    const coords = []
    const values = []
    const indices = []

    if (sliceAxis === 'x') {
      sliceIdx = Math.floor(slicePosition * (nx - 1))
      width = ny
      height = nz

      for (let j = 0; j < ny; j++) {
        for (let k = 0; k < nz; k++) {
          coords.push(
            coordData[0][sliceIdx][j][k],
            coordData[1][sliceIdx][j][k],
            coordData[2][sliceIdx][j][k]
          )
          values.push(pressData[sliceIdx][j][k])
        }
      }
    } else if (sliceAxis === 'y') {
      sliceIdx = Math.floor(slicePosition * (ny - 1))
      width = nx
      height = nz

      for (let i = 0; i < nx; i++) {
        for (let k = 0; k < nz; k++) {
          coords.push(
            coordData[0][i][sliceIdx][k],
            coordData[1][i][sliceIdx][k],
            coordData[2][i][sliceIdx][k]
          )
          values.push(pressData[i][sliceIdx][k])
        }
      }
    } else {
      sliceIdx = Math.floor(slicePosition * (nz - 1))
      width = nx
      height = ny

      for (let i = 0; i < nx; i++) {
        for (let j = 0; j < ny; j++) {
          coords.push(
            coordData[0][i][j][sliceIdx],
            coordData[1][i][j][sliceIdx],
            coordData[2][i][j][sliceIdx]
          )
          values.push(pressData[i][j][sliceIdx])
        }
      }
    }

    for (let i = 0; i < width - 1; i++) {
      for (let j = 0; j < height - 1; j++) {
        const a = i * height + j
        const b = (i + 1) * height + j
        const c = i * height + (j + 1)
        const d = (i + 1) * height + (j + 1)
        indices.push(a, b, c, b, d, c)
      }
    }

    const minVal = Math.min(...values)
    const maxVal = Math.max(...values)
    const range = maxVal - minVal || 1

    const colors = new Float32Array(values.length * 3)
    for (let i = 0; i < values.length; i++) {
      const t = (values[i] - minVal) / range
      const color = colormaps[colormap](t)
      colors[i * 3] = color[0]
      colors[i * 3 + 1] = color[1]
      colors[i * 3 + 2] = color[2]
    }

    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    geo.setIndex(indices)
    geo.computeVertexNormals()

    return { geometry: geo, minVal, maxVal }
  }, [data, showPressure, slicePosition, sliceAxis, colormap, currentTimestep])

  if (!geometry) return null

  return (
    <mesh ref={meshRef} geometry={geometry} frustumCulled={true}>
      <meshBasicMaterial vertexColors side={THREE.DoubleSide} />
    </mesh>
  )
}

function DomainOutline({ data }) {
  if (!data) return null

  const bounds = data.bounds
  const width = bounds.x_max - bounds.x_min
  const height = bounds.y_max - bounds.y_min
  const depth = bounds.z_max - bounds.z_min

  const geometry = useMemo(() => {
    return new THREE.EdgesGeometry(new THREE.BoxGeometry(width, height, depth))
  }, [width, height, depth])

  return (
    <group position={[bounds.x_min + width / 2, bounds.y_min + height / 2, bounds.z_min + depth / 2]}>
      <lineSegments geometry={geometry}>
        <lineBasicMaterial color="#4488ff" />
      </lineSegments>
    </group>
  )
}

function Scene({ data, settings }) {
  return (
    <>
      <PerspectiveCamera makeDefault position={[2, 2, 2]} fov={60} />
      <OrbitControls enableDamping dampingFactor={0.05} />

      <ambientLight intensity={0.5} />
      <directionalLight position={[5, 5, 5]} intensity={1} />
      <directionalLight position={[-5, -5, -5]} intensity={0.3} />

      <Grid
        args={[10, 10]}
        cellSize={0.1}
        cellThickness={0.5}
        cellColor="#6f6f6f"
        sectionSize={1}
        sectionThickness={1}
        sectionColor="#9d4b4b"
        fadeDistance={50}
        fadeStrength={1}
        followCamera={false}
        infiniteGrid={false}
      />

      <AxesHelper args={[1]} />

      <DomainOutline data={data} />
      <PressureSlice data={data} settings={settings} />
      <VelocityVectors data={data} settings={settings} />
    </>
  )
}

function ColorBar({ min, max, colormap }) {
  const colors = []
  for (let i = 0; i <= 100; i++) {
    const t = i / 100
    const c = colormaps[colormap](t)
    colors.push(
      <div
        key={i}
        style={{
          flex: 1,
          backgroundColor: `rgb(${Math.floor(c[0] * 255)}, ${Math.floor(c[1] * 255)}, ${Math.floor(c[2] * 255)})`,
        }}
      />
    )
  }

  return (
    <div>
      <div style={{ display: 'flex', height: 20, borderRadius: 4, overflow: 'hidden' }}>
        {colors}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4, fontSize: 11 }}>
        <span>{min.toExponential(2)}</span>
        <span>{((min + max) / 2).toExponential(2)}</span>
        <span>{max.toExponential(2)}</span>
      </div>
    </div>
  )
}

function useDataLoader() {
  const [loading, setLoading] = useState(false)
  const [loadingProgress, setLoadingProgress] = useState(0)
  const [loadedTimesteps, setLoadedTimesteps] = useState(new Set())

  const loadTimestepData = useCallback(async (simulationId, timestepIndex, onProgress) => {
    try {
      const response = await simulationAPI.getVisualizationData(simulationId)
      const totalSteps = response.data.timesteps.length
      const chunkSize = Math.max(1, Math.ceil(totalSteps / 5))

      for (let i = 0; i < totalSteps; i += chunkSize) {
        await new Promise(resolve => setTimeout(resolve, 50))
        const progress = Math.min(100, Math.round((i + chunkSize) / totalSteps * 100))
        onProgress?.(progress)
      }

      return response.data
    } catch (error) {
      throw error
    }
  }, [])

  return { loading, setLoading, loadingProgress, setLoadingProgress, loadedTimesteps, loadTimestepData }
}

function Visualization() {
  const navigate = useNavigate()
  const location = useLocation()
  const {
    currentSimulation,
    visualizationData,
    setVisualizationData,
    selectedTimestep,
    setSelectedTimestep,
    isPlaying,
    setIsPlaying,
    visualizationSettings,
    updateVisualizationSettings,
    simulations,
  } = useSimulationStore()

  const { loading, setLoading, loadingProgress, setLoadingProgress, loadTimestepData } = useDataLoader()
  const [selectedSimId, setSelectedSimId] = useState(null)
  const [showAdvancedControls, setShowAdvancedControls] = useState(false)
  const playIntervalRef = useRef(null)

  const sim = location.state?.simulation || currentSimulation

  useEffect(() => {
    if (sim && (sim.status === 'completed' || sim.status === 'partial')) {
      loadVisualizationData(sim.simulation_id)
    }
  }, [sim])

  useEffect(() => {
    if (isPlaying && visualizationData) {
      playIntervalRef.current = setInterval(() => {
        setSelectedTimestep((prev) => {
          const next = prev + 1
          if (next >= visualizationData.timesteps.length) {
            setIsPlaying(false)
            return 0
          }
          return next
        })
      }, 200)
    }

    return () => {
      if (playIntervalRef.current) {
        clearInterval(playIntervalRef.current)
      }
    }
  }, [isPlaying, visualizationData])

  const loadVisualizationData = async (simulationId) => {
    setLoading(true)
    setLoadingProgress(0)
    try {
      const data = await loadTimestepData(simulationId, 0, (progress) => {
        setLoadingProgress(progress)
      })
      setVisualizationData(data)
      setSelectedTimestep(0)
      message.success(`数据加载成功，共 ${data.timesteps.length} 个时间步`)
    } catch (error) {
      message.error('加载数据失败: ' + (error.response?.data?.detail || error.message))
    } finally {
      setLoading(false)
    }
  }

  const handleSimChange = (simId) => {
    setSelectedSimId(simId)
    const selectedSim = simulations.find((s) => s.simulation_id === simId)
    if (selectedSim && (selectedSim.status === 'completed' || selectedSim.status === 'partial')) {
      loadVisualizationData(simId)
    }
  }

  const handlePlayPause = () => {
    setIsPlaying(!isPlaying)
  }

  const handleReset = () => {
    setSelectedTimestep(0)
    setIsPlaying(false)
  }

  const handleExport = async (format) => {
    if (!sim) {
      message.warning('请先选择一个仿真任务')
      return
    }

    try {
      message.loading({ content: `正在导出 ${format.toUpperCase()} 格式...`, key: 'export' })

      const response = await simulationAPI.exportSimulation(
        sim.simulation_id,
        format,
        ['velocity', 'pressure', 'vorticity']
      )

      const blob = new Blob([response.data])
      const url = window.URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `${sim.simulation_id}_export.${format}`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      window.URL.revokeObjectURL(url)

      message.success({ content: '导出成功', key: 'export' })
    } catch (error) {
      message.error({
        content: '导出失败: ' + (error.response?.data?.detail || error.message),
        key: 'export'
      })
    }
  }

  const settings = {
    ...visualizationSettings,
    currentTimestep: selectedTimestep,
  }

  const completedSims = simulations.filter((s) =>
    s.status === 'completed' || s.status === 'partial'
  )

  const dataRange = useMemo(() => {
    if (!visualizationData || !visualizationData.fields?.pressure) return { min: 0, max: 1 }

    const pressData = visualizationData.fields.pressure.data
    let min = Infinity
    let max = -Infinity

    const firstTimestep = pressData[0]
    for (let i = 0; i < firstTimestep.length; i++) {
      for (let j = 0; j < firstTimestep[i].length; j++) {
        for (let k = 0; k < firstTimestep[i][j].length; k++) {
          const val = firstTimestep[i][j][k]
          min = Math.min(min, val)
          max = Math.max(max, val)
        }
      }
    }

    return { min, max }
  }, [visualizationData])

  const currentTime = visualizationData?.timesteps?.[selectedTimestep] || 0
  const totalTime = visualizationData?.timesteps?.length || 0

  return (
    <div>
      <Row gutter={[16, 16]}>
        <Col xs={24} xl={18}>
          <Card
            title={
              <Space>
                <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/')} size="small">
                  返回
                </Button>
                <Title level={4} style={{ margin: 0 }}>
                  3D 可视化
                </Title>
                {sim && <Tag color={sim.status === 'partial' ? 'orange' : 'blue'}>{sim.config.name}</Tag>}
              </Space>
            }
            extra={
              <Space>
                {visualizationData?.metadata?.adaptive_sampling && (
                  <Tag color="green">自适应采样</Tag>
                )}
                <Select
                  placeholder="选择仿真任务"
                  style={{ width: 200 }}
                  value={selectedSimId || sim?.simulation_id}
                  onChange={handleSimChange}
                  showSearch
                >
                  {completedSims.map((s) => (
                    <Option key={s.simulation_id} value={s.simulation_id}>
                      {s.config.name} ({s.status === 'partial' ? '部分完成' : '已完成'})
                    </Option>
                  ))}
                </Select>
                {sim && (
                  <Space.Compact>
                    <Button
                      icon={<ExportOutlined />}
                      onClick={() => handleExport('vtk')}
                    >
                      VTK
                    </Button>
                    <Button
                      icon={<ExportOutlined />}
                      onClick={() => handleExport('npz')}
                    >
                      NPZ
                    </Button>
                    <Button
                      icon={<ExportOutlined />}
                      onClick={() => handleExport('json')}
                    >
                      JSON
                    </Button>
                  </Space.Compact>
                )}
              </Space>
            }
          >
            {loading ? (
              <div className="visualization-container"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  height: 600,
                  gap: 16,
                }}
              >
                <Spin size="large" tip={`加载仿真数据中... ${loadingProgress}%`} />
                <Progress percent={loadingProgress} style={{ width: 300 }} />
                <Text type="secondary">正在处理三维流场数据，请稍候...</Text>
              </div>
            ) : visualizationData ? (
              <div className="visualization-container">
                <Canvas dpr={[1, 2]} performance={{ min: 0.5 }}>
                  <Scene data={visualizationData} settings={settings} />
                </Canvas>

                <div className="visualization-controls">
                  <div className="control-panel" style={{ width: 220 }}>
                    <Space direction="vertical" style={{ width: '100%' }} size="small">
                      <Text strong>显示选项</Text>

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text>速度矢量</Text>
                        <Switch
                          checked={visualizationSettings.showVelocity}
                          onChange={(checked) =>
                            updateVisualizationSettings({ showVelocity: checked })
                          }
                        />
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text>压力切片</Text>
                        <Switch
                          checked={visualizationSettings.showPressure}
                          onChange={(checked) =>
                            updateVisualizationSettings({ showPressure: checked })
                          }
                        />
                      </div>

                      <Button
                        type="link"
                        size="small"
                        icon={showAdvancedControls ? <UpOutlined /> : <DownOutlined />}
                        onClick={() => setShowAdvancedControls(!showAdvancedControls)}
                        style={{ padding: 0 }}
                      >
                        {showAdvancedControls ? '收起高级选项' : '展开高级选项'}
                      </Button>

                      {showAdvancedControls && (
                        <>
                          <Divider style={{ margin: '8px 0' }} />

                          <Text strong>速度缩放</Text>
                          <InputNumber
                            min={0.01}
                            max={5}
                            step={0.01}
                            value={visualizationSettings.velocityScale}
                            onChange={(value) =>
                              updateVisualizationSettings({ velocityScale: value })
                            }
                            style={{ width: '100%' }}
                          />

                          <Text strong>箭头密度</Text>
                          <Slider
                            min={10}
                            max={200}
                            step={10}
                            value={visualizationSettings.glyphDensity}
                            onChange={(value) =>
                              updateVisualizationSettings({ glyphDensity: value })
                            }
                          />

                          <Text strong>颜色映射</Text>
                          <Select
                            value={visualizationSettings.colormap}
                            onChange={(value) =>
                              updateVisualizationSettings({ colormap: value })
                            }
                            style={{ width: '100%' }}
                          >
                            <Option value="viridis">Viridis</Option>
                            <Option value="rainbow">Rainbow</Option>
                            <Option value="coolwarm">CoolWarm</Option>
                          </Select>

                          <Divider style={{ margin: '8px 0' }} />

                          <Text strong>切片轴</Text>
                          <Select
                            value={visualizationSettings.sliceAxis}
                            onChange={(value) =>
                              updateVisualizationSettings({ sliceAxis: value })
                            }
                            style={{ width: '100%' }}
                          >
                            <Option value="x">X 轴</Option>
                            <Option value="y">Y 轴</Option>
                            <Option value="z">Z 轴</Option>
                          </Select>

                          <Text strong>切片位置: {visualizationSettings.slicePosition.toFixed(2)}</Text>
                          <Slider
                            min={0}
                            max={1}
                            step={0.01}
                            value={visualizationSettings.slicePosition}
                            onChange={(value) =>
                              updateVisualizationSettings({ slicePosition: value })
                            }
                          />

                          <ColorBar
                            min={dataRange.min}
                            max={dataRange.max}
                            colormap={visualizationSettings.colormap}
                          />
                        </>
                      )}
                    </Space>
                  </div>

                  <div className="timeline-controls" style={{ padding: '16px 24px' }}>
                    <Space direction="vertical" style={{ width: '100%' }} size="small">
                      <Space>
                        <Button
                          type={isPlaying ? 'default' : 'primary'}
                          icon={isPlaying ? <PauseCircleOutlined /> : <PlayCircleOutlined />}
                          onClick={handlePlayPause}
                        >
                          {isPlaying ? '暂停' : '播放'}
                        </Button>
                        <Button icon={<ReloadOutlined />} onClick={handleReset}>
                          重置
                        </Button>
                        <Text>
                          时间步: {selectedTimestep + 1} / {totalTime}
                        </Text>
                        <Text type="secondary">
                          当前时间: {currentTime.toFixed(4)} s
                        </Text>
                      </Space>
                      <Slider
                        min={0}
                        max={totalTime - 1}
                        step={1}
                        value={selectedTimestep}
                        onChange={(value) => {
                          setIsPlaying(false)
                          setSelectedTimestep(value)
                        }}
                        tooltip={{
                          formatter: (value) => `时间步 ${value + 1}: ${visualizationData.timesteps[value].toFixed(4)}s`
                        }}
                      />
                    </Space>
                  </div>
                </div>
              </div>
            ) : (
              <div className="visualization-container"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  height: 600,
                }}
              >
                <div style={{ textAlign: 'center' }}>
                  <ExperimentOutlined style={{ fontSize: 64, color: '#ccc', marginBottom: 16 }} />
                  <Text type="secondary">选择一个已完成的仿真任务查看可视化结果</Text>
                </div>
              </div>
            )}
          </Card>
        </Col>

        <Col xs={24} xl={6}>
          <Card title={<Space><SettingOutlined /><Text strong>统计信息</Text></Space>}>
            {visualizationData ? (
              <Space direction="vertical" style={{ width: '100%' }} size="middle">
                <div>
                  <Text type="secondary">网格分辨率</Text>
                  <div style={{ fontSize: 24, fontWeight: 'bold' }}>
                    {visualizationData.fields?.velocity?.shape
                      ? `${visualizationData.fields.velocity.shape[1]} × ${visualizationData.fields.velocity.shape[2]} × ${visualizationData.fields.velocity.shape[3]}`
                      : 'N/A'}
                  </div>
                </div>

                <div>
                  <Text type="secondary">时间步数</Text>
                  <div style={{ fontSize: 24, fontWeight: 'bold' }}>
                    {visualizationData.timesteps?.length || 0}
                  </div>
                </div>

                <div>
                  <Text type="secondary">总仿真时间</Text>
                  <div style={{ fontSize: 24, fontWeight: 'bold' }}>
                    {visualizationData.timesteps?.length
                      ? `${visualizationData.timesteps[visualizationData.timesteps.length - 1].toFixed(3)} s`
                      : 'N/A'}
                  </div>
                </div>

                <div>
                  <Text type="secondary">降采样因子</Text>
                  <div style={{ fontSize: 24, fontWeight: 'bold' }}>
                    {visualizationData.metadata?.downsample_factor || 1}
                  </div>
                </div>

                <div>
                  <Text type="secondary">点数量</Text>
                  <div style={{ fontSize: 20, fontWeight: 'bold', color: '#1890ff' }}>
                    {visualizationData.fields?.velocity?.shape
                      ? visualizationData.fields.velocity.shape[1] *
                        visualizationData.fields.velocity.shape[2] *
                        visualizationData.fields.velocity.shape[3]
                      : 0}
                  </div>
                </div>

                <div>
                  <Text type="secondary">数据处理方式</Text>
                  <Tag color={visualizationData.metadata?.adaptive_sampling ? 'green' : 'blue'}>
                    {visualizationData.metadata?.adaptive_sampling ? '自适应采样' : '均匀采样'}
                  </Tag>
                </div>

                <Divider />

                <div>
                  <Text type="secondary">压力范围</Text>
                  <div>
                    <Tag>{dataRange.min.toExponential(2)} Pa</Tag>
                    <Text> ~ </Text>
                    <Tag color="red">{dataRange.max.toExponential(2)} Pa</Tag>
                  </div>
                </div>

                {sim?.status === 'partial' && (
                  <Alert
                    message="部分结果"
                    description="该仿真由于收敛问题提前终止，显示的为部分计算结果"
                    type="warning"
                    showIcon
                  />
                )}
              </Space>
            ) : (
              <Text type="secondary">加载数据后显示统计信息</Text>
            )}
          </Card>
        </Col>
      </Row>
    </div>
  )
}

export default Visualization
