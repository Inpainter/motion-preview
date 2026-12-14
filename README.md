# Passwatch（隘口战记）· 动效预览库与 Godot 实装对接指南

本仓库（`Inpainter/motion-preview`）集中托管 Passwatch **四轨原子积木拼接器（`M0–M2`）** 以及全部 **51 项独立 3D 动效交互预览（`#01–#51`）** 与对应视觉物理规格，供指挥官审阅及开发组（Godot 4.7）实装参照。

- **交互预览总台**：[index.html](index.html)（统一 `4:3` 视口，默认打开 `M0 · 四轨原子积木自由拼接器`）
- **原子积木内核**：[previews/vfx_modules.js](previews/vfx_modules.js)（四轨独立状态机与无缝位姿交接协议）
- **完整视觉与物理规格书**：[VISUAL_SPEC.md](VISUAL_SPEC.md)

---

## 一、开发组必读：四轨原子积木架构与核心改动摘要

若你正在将本仓库动效接入 Godot 4.7（`MotionRig.gd`），请按以下模块化架构与定案参数实现，切勿将“起手、命中、受击位移、死亡崩碎”写死在同一个动画剪辑中：

1. **四轨正交积木拼接协议（`previews/vfx_modules.js` & `previews/composer_preview.html`）**
   每条战斗结算事件流拆为 4 个独立轨道自由拼接：
   - **轨道 1 · 起手与投射（`Delivery` / `evalDelivery`）**：负责攻击者突进、远程光束、火球抛物线、治疗光弧，并在 `tHit` 拍输出冲击向量 `(dirX, dirY)`，随后攻击者独立回位；
   - **轨道 2 · 命中与场效（`Impact`）**：纯空间叠加（定帧 `Hit-Stop`、屏震、冲击波、格挡碎裂、翠金回春波），不修改卡牌变换矩阵；
   - **轨道 3 · 受击物理响应（`Reaction` / `evalReaction`）**：驱动受击牌位移与翻滚（`recoil` 后退回弹 / `upward_flip` 360° 真双面抛翻 / `bounce_slide` 冲量低空滑退微弹），并在峰值或落地帧实时输出 `(gx, gy, gz, handoffDt)`；
   - **轨道 4 · 进退场与终局（`Outcome`）**：从轨道 3 的交接位姿 `(gx, gy, gz)` 无缝接管，执行 `shatter_6`（6 片厚边物理崩碎）、`shatter_10`（主将 10 片慢动作崩碎）、`freeze`（双脊切面结冰）、`lifesteal`（7 缕吸血回流）或 `reborn`（崩碎后全息重构复活）。

2. **统一全局物理常数（`previews/stage_runtime.js`）**
   - 世界重力基准：`GRAVITY = 24.0 u/s²`（预览台支持 `12–40 u/s²` 实时验证，所有抛物线滞空、坠砸、崩碎均由该值实时计算，禁止写死时间常量）。
   - 全局演出倍速：`GLOBAL_TIME_SCALE = 0.75×`。
   - 物理步进频率：`120 Hz` 刚体地面接触求解。

3. **`#11 部署登场 · 物理拍落` 改用 120 Hz 四角 PGS 刚体求解（`previews/card_lifecycle_preview.html`）**
   - 松手初态保持前倾 `pitch = +24°`、侧倾 `roll = +9°`、偏航 `yaw = -3°` 与下抛初速 `vz = -1.15 u/s`，在重力 `g` 下加速坠落；最低单角先磕地产生偏心力矩，经 4 轮 PGS 接触冲量迭代（分档恢复系数 `e = 0.28 / 0.14 / 0` + 接触角阻尼）将牌体加速甩平并带出对侧微翘的“啪-嗒”二次磕地；阴影按四个底角各自离地高度实时投影闭合。

4. **`#36 巨大火球高抛` 与 `#47 长枪穿刺双格` 真双面 360° 翻转规范**
   - 所有空中翻转牌体（`#36`、`#37–#39`、`#47`）必须渲染 **45° 厚黄铜侧壁 + 独立雕刻牌背**（启用正反面法线剔除切换），确保翻转经过 `90°–270°` 阶段实体连续可见。

5. **关键禁用边界（铁律）**
   - **手牌抽牌（`#07`）**：取消“从牌堆飞入手牌”的飞行轨迹，改为邻牌让位 + 原地 `0.62s` 自下而上像素晶化合成。
   - **瞄准指示器（`#01–#06`）**：必须使用单一体挤压 3D Mesh + 连续 `UV.x` Alpha 渐变，严禁拼接两个独立 Mesh 产生叠色暗带。
   - **近战打击与死亡解耦（`#21–#26`）**：打击模块仅处理受击回弹与破盾，致死时由轨道 4 拼接 `O_Shatter6` 模块。

---

## 二、目录结构与文件映射

```text
motion-preview/
├── index.html                                  # 检阅总台（置顶 M0–M2 原子拼接器 + #01–#51 全量条目）
├── README.md                                   # 本文件（开发对接入口指南）
├── VISUAL_SPEC.md                              # 完整视觉交互与动效参数规格书（含四轨模块接口表）
└── previews/
    ├── stage_runtime.js                        # 公共运行时：OrbitCamera、PostMessage 桥接、evalUpwardLaunch
    ├── vfx_modules.js                          # 四轨原子积木内核：evalDelivery / evalReaction / 轨道定义表
    ├── composer_preview.html                   # M0–M2    交互式四轨原子积木自由拼接器
    ├── indicator_preview.html                  # #01–#06  瞄准指示器（晶拱 / 光棱 / 箭块 / 穿刺 / 拦截 / 技能）
    ├── card_lifecycle_preview.html             # #07–#14  卡牌进退场（晶化 / 石砖升降 / 120Hz 刚体拍落 / 6 片崩碎 / 金焰）
    ├── freeze_preview.html                     # #15–#16  冻结（8 边形双脊结冰 / 闪电裂痕破冰）
    ├── divine_shield_preview.html              # #17–#20  圣盾（切角竖盾 / 六角晶盾展开与格挡碎裂）
    ├── melee_slam_preview.html                 # #21–#26  近战轻中重击 / 0 伤破盾 / 远程激光 / 龙息喷焰
    ├── spell_card_flight_preview.html          # #27–#29  法术实体牌 3D 飞行姿态（侧倾抛弧 / 疾掠俯冲 / 凌空竖立）
    ├── spell_flight_preview.html               # #30–#33  法术弹道（炽晶抛射 / 极速冰枪 / 贴地风弧 / 凌空盖印）
    ├── heavy_weapons_preview.html              # #34–#36  重火力（8 枚齐射 / 天基轨道激光 / 巨大火球高抛）
    ├── upward_launch_preview.html              # #37–#39  下方冲力抛翻（地爆直抛 / 冲击波斜抛 / 抛翻砸地崩碎缝合）
    ├── keywords_vfx_preview.html               # #40–#43  核心词条（吸血回流 / 复生全息重构 / 剧毒即死 / 沉默封言令）
    ├── field_mechanics_preview.html            # #44–#46  战场机制（时间锁 1/3→3/3 / 满格晶化产牌 / 陷阱 3D 反制）
    ├── tactical_combat_preview.html            # #47–#49  战术与终局（长枪穿刺双格 / 军旗光环增幅 / 主将 10 片终局崩碎）
    └── heal_vfx_preview.html                   # #50–#51  获得回复效果（自身直接回复 / 指向治疗灌注）
```

---

## 三、本地预览方式

在仓库根目录启动任意静态 HTTP 服务（避免 `file://` 下跨 `iframe` 通信受限）：

```bash
python -m http.server 8765
```

浏览器访问 `http://localhost:8765/index.html` 即可检阅全部动效与原子拼接器。
