# 流体力学有限元仿真可视化平台

Fluid Dynamics FEM Simulation Visualization Platform

## 项目概述

本平台是一个基于 Web 的计算流体力学（CFD）仿真可视化系统，集成了数值求解、数据处理和三维可视化功能。系统采用前后端分离架构，后端基于 Python + FastAPI + FEniCS 实现流体力学仿真服务，前端基于 React + Three.js 实现交互式 3D 可视化。

## 核心功能

### 后端服务
- **流体力学仿真服务**：基于有限差分法（FDM）和有限元法（FEM）的纳维-斯托克斯方程求解器
- **支持参数配置**：密度、粘度、初始条件、边界条件等
- **多种求解器**：Chorin 投影法、FEniCS 有限元求解器
- **数据处理服务**：降采样、插值、派生物理量计算（涡量、散度等）
- **仿真配置管理**：支持保存和加载配置模板

### 前端可视化
- **3D 可视化模块**：基于 Three.js 的交互式渲染
- **速度场可视化**：矢量箭头、流线显示
- **压力场可视化**：切片渲染、等值面
- **时间序列动画**：支持播放、暂停、逐帧浏览
- **视角控制**：旋转、平移、缩放
- **可视化参数调节**：颜色映射、箭头密度、切片位置等

## 技术栈

### 后端
- **Python 3.9+**
- **FastAPI**：高性能 Web 框架
- **NumPy / SciPy**：数值计算
- **FEniCS / DOLFIN**：有限元求解器（可选）
- **PyVista / VTK**：数据处理和可视化（可选）
- **scikit-image**：等值面提取（可选）

### 前端
- **React 18**：UI 框架
- **Three.js**：3D 渲染引擎
- **@react-three/fiber**：Three.js 的 React 绑定
- **@react-three/drei**：Three.js 辅助组件
- **Ant Design**：UI 组件库
- **Zustand**：状态管理
- **Axios**：HTTP 客户端
- **Vite**：构建工具

## 项目结构

```
m4/
├── backend/                          # 后端服务
│   ├── app/
│   │   ├── __init__.py
│   │   ├── main.py                   # FastAPI 主入口
│   │   ├── api/                      # API 路由
│   │   │   ├── __init__.py
│   │   │   └── routes.py             # 接口定义
│   │   ├── simulation/               # 仿真服务
│   │   │   ├── __init__.py
│   │   │   ├── solver.py             # 求解器基类
│   │   │   └── navier_stokes.py      # 纳维-斯托克斯求解器
│   │   ├── processing/               # 数据处理服务
│   │   │   ├── __init__.py
│   │   │   └── data_processor.py     # 数据处理模块
│   │   ├── models/                   # 数据模型
│   │   │   ├── __init__.py
│   │   │   └── schemas.py            # Pydantic 模型
│   │   └── utils/                    # 工具函数
│   │       ├── __init__.py
│   │       └── config.py
│   ├── data/                         # 仿真数据存储
│   ├── requirements.txt              # Python 依赖
│   └── run.py                        # 启动脚本
│
├── frontend/                         # 前端应用
│   ├── src/
│   │   ├── main.jsx                  # 应用入口
│   │   ├── App.jsx                   # 主应用组件
│   │   ├── components/               # UI 组件
│   │   │   ├── SimulationPage.jsx    # 仿真工作台
│   │   │   ├── ConfigPanel.jsx       # 参数配置面板
│   │   │   ├── Visualization.jsx     # 3D 可视化组件
│   │   │   └── TemplateManager.jsx   # 模板管理
│   │   ├── services/                 # API 服务
│   │   │   └── api.js                # HTTP 接口封装
│   │   ├── store/                    # 状态管理
│   │   │   └── index.js              # Zustand store
│   │   └── styles/                   # 样式文件
│   │       └── index.css
│   ├── index.html
│   ├── package.json
│   └── vite.config.js
│
└── README.md
```

## 快速开始

### 环境要求

- Python 3.9+
- Node.js 16+
- npm 或 yarn

### 后端安装与运行

1. 进入后端目录：
```bash
cd backend
```

2. 创建虚拟环境（推荐）：
```bash
python -m venv venv
source venv/bin/activate  # Windows: venv\Scripts\activate
```

3. 安装依赖：
```bash
pip install -r requirements.txt
```

4. 启动后端服务：
```bash
python run.py
```

后端服务将在 `http://localhost:8000` 启动

API 文档地址：
- Swagger UI: `http://localhost:8000/docs`
- ReDoc: `http://localhost:8000/redoc`

### 前端安装与运行

1. 进入前端目录：
```bash
cd frontend
```

2. 安装依赖：
```bash
npm install
```

3. 启动开发服务器：
```bash
npm run dev
```

前端应用将在 `http://localhost:3000` 启动

## 核心算法

### 纳维-斯托克斯方程

系统求解不可压缩流体的纳维-斯托克斯方程：

```
动量方程: ρ(∂u/∂t + u·∇u) = -∇p + μ∇²u + f
连续性方程: ∇·u = 0
```

其中：
- `u` 是速度矢量
- `p` 是压力
- `ρ` 是流体密度
- `μ` 是动力粘度
- `f` 是体积力

### Chorin 投影法

采用 Chorin 投影法分步求解：

1. **预测步**：不考虑压力梯度，计算中间速度场
2. **投影步**：求解 Poisson 方程获得压力场
3. **校正步**：利用压力梯度校正速度场，保证无散条件

### 边界条件

支持以下边界条件类型：
- `no_slip`：无滑移壁面
- `inflow`：入口速度边界
- `outflow`：出口边界
- `dirichlet`：固定值边界
- `neumann`：梯度边界
- `periodic`：周期性边界

## 使用指南

### 1. 创建仿真任务

1. 访问 `http://localhost:3000`
2. 在"参数配置"页面设置流体参数、网格配置、求解器参数
3. 添加必要的边界条件
4. 点击"保存为模板"可保存当前配置
5. 在"仿真工作台"点击"开始新仿真"

### 2. 查看仿真结果

1. 等待仿真任务完成（状态变为"已完成"）
2. 点击"查看"进入可视化页面
3. 使用控制面板调节显示选项：
   - 开关速度矢量/压力切片显示
   - 调节速度缩放和箭头密度
   - 选择切片轴和位置
   - 切换颜色映射方案

### 3. 使用配置模板

1. 进入"配置模板"页面
2. 浏览可用的模板（包含3个内置基准算例）
3. 点击"使用"直接开始仿真
4. 点击"编辑"加载模板进行修改

## API 接口说明

### 仿真管理

- `POST /api/v1/simulations` - 创建新仿真
- `GET /api/v1/simulations` - 获取仿真列表
- `GET /api/v1/simulations/{id}` - 获取仿真详情
- `GET /api/v1/simulations/{id}/status` - 获取仿真状态
- `GET /api/v1/simulations/{id}/visualization` - 获取可视化数据
- `DELETE /api/v1/simulations/{id}` - 删除仿真

### 模板管理

- `POST /api/v1/templates` - 创建模板
- `GET /api/v1/templates` - 获取模板列表
- `GET /api/v1/templates/{id}` - 获取模板详情
- `DELETE /api/v1/templates/{id}` - 删除模板

### 元数据

- `GET /api/v1/boundary-conditions/types` - 获取边界条件类型
- `GET /api/v1/solvers/types` - 获取求解器类型

## 性能优化建议

1. **网格分辨率**：建议从较低分辨率（如 16x16x8）开始调试，逐步提高
2. **时间步长**：根据 CFL 条件选择合适的时间步长
3. **降采样**：可视化时使用降采样因子提高渲染性能
4. **FEniCS 支持**：如需更高精度，可安装 FEniCS 使用有限元求解器

### 安装 FEniCS（可选）

FEniCS 是可选依赖，用于提供更高精度的有限元求解：

**Ubuntu/Debian:**
```bash
sudo apt-get install fenics
```

**使用 conda:**
```bash
conda install -c conda-forge fenics
```

## 常见问题

### 1. 后端启动失败
- 检查 Python 版本是否 >= 3.9
- 确认所有依赖已正确安装
- 查看错误日志，确认端口 8000 未被占用

### 2. 前端无法连接后端
- 确认后端服务已启动
- 检查 vite.config.js 中的代理配置
- 确认 API 地址配置正确

### 3. 仿真运行缓慢
- 降低网格分辨率
- 增大时间步长（注意稳定性）
- 减少总仿真时间

### 4. 3D 可视化卡顿
- 增大降采样因子
- 减小箭头密度
- 关闭部分显示选项

## 扩展开发

### 添加新的求解器

1. 在 `backend/app/simulation/` 中创建新的求解器类
2. 继承 `FluidSolver` 基类
3. 实现抽象方法
4. 在 `create_solver()` 函数中注册新求解器

### 添加新的可视化方式

1. 在 `frontend/src/components/Visualization.jsx` 中创建新的 Three.js 组件
2. 在控制面板添加相应的控制选项
3. 在状态管理中添加新的设置项

## 许可证

MIT License

## 联系方式

如有问题或建议，请提交 Issue 或 Pull Request。
