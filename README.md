# Passwatch（隘口战记）· 动效预览库与 Godot 实装对接指南

本仓库（`Inpainter/motion-preview`）集中托管 Passwatch 全部 **49 项独立 3D 动效交互预览** 与对应视觉物理规格，供指挥官审阅及开发组（Godot 4.7）实装参照。

- **交互预览总台**：[index.html](index.html)（统一 `4:3` 视口，支持自由 3D 旋转/俯仰、倍速 `0.5×–1.25×`、重力 `g` 实时调节）
- **完整视觉与物理规格书**：[VISUAL_SPEC.md](VISUAL_SPEC.md)

---

## 一、开发组必读：本轮核心物理与结构改动摘要

若你正在将本仓库动效接入 Godot 4.7（`MotionRig.gd`），请优先关注以下最新定案改动，切勿按早期缓动插值逻辑实现：

1. **统一全局物理常数（`previews/stage_runtime.js`）**
   - 世界重力基准：`GRAVITY = 24.0 u/s²`（预览台支持 `12–40 u/s²` 实时验证，所有抛物线滞空、坠砸、崩碎均由该值实时计算，禁止写死时间常量）。
   - 全局演出倍速：`GLOBAL_TIME_SCALE = 0.75×`。
   - 物理步进频率：`120 Hz` 刚体地面接触求解。

2. **`#11 部署登场 · 物理拍落` 改用 120 Hz 四角 PGS 刚体求解（`previews/card_lifecycle_preview.html`）**
   - **禁止**使用减速缓动下落或在触地帧将倾角强行归零。
   - 实装规则（详见 `simulateCardSlam()`）：松手初态保持前倾 `pitch = +24°`、侧倾 `roll = +9°`、偏航 `yaw = -3°` 与下抛初速 `vz = -1.15 u/s`，在重力 `g` 下加速坠落；最低单角先磕地产生偏心力矩，经 4 轮 PGS 接触冲量迭代（分档恢复系数 `e = 0.28 / 0.14 / 0` + 接触角阻尼）将牌体加速甩平并带出对侧微翘的“啪-嗒”二次磕地；阴影按四个底角各自离地高度实时投影闭合。

3. **抽离共享物理模块 `PasswatchStage.evalUpwardLaunch`（`previews/stage_runtime.js`）**
   - `#37 地爆直抛`、`#38 冲击波斜抛`、`#39 抛翻砸地崩碎` 与 `#47 长枪穿刺双格` 统一调用同一套重力滞空公式 $T_{\text{air}} = \sqrt{8H/g}$、真双面 360° 空中翻转及落地弹性微弹（$H_2 \approx 0.11 H$）模型。

4. **`#47 战术 · 长枪穿刺双格` 改为“挑飞前排 + 二段实体穿过前排格撞击后排”（`previews/tactical_combat_preview.html`）**
   - **禁止**攻击牌停在原地仅靠延长光束穿刺后排。
   - 两段实体时序（详见 `renderPierce()`）：
     1. `0.34s–0.53s`：攻击牌突刺撞击前排目标（`-4`，`0.07s` 猩红定帧），向上挑起并调用 `evalUpwardLaunch(..., { mode: 'pierce_flip', peakZ: 1.85 })` 使前排牌面腾空执行真双面 360° 翻转；
     2. `0.53s–0.74s`：趁前排牌腾空让出通路，攻击牌**实体直接穿过前排格**继续前冲至后排身前（`y = +0.44`），物理撞击后排目标并触发暖金定帧、冲击波、受击后退回弹与 `-2 穿刺` 跳字；
     3. `0.74s` 后：攻击牌弧线归位，前排牌完成 360° 翻转后落回原格并触发弹性微弹与环形落尘。

5. **关键禁用边界（铁律）**
   - **手牌抽牌（`#07`）**：彻底取消“从牌堆飞入手牌”的飞行轨迹，改为邻牌让位 + 原地 `0.62s` 自下而上像素晶化合成。
   - **瞄准指示器（`#01–#06`）**：必须使用单一体挤压 3D Mesh + 连续 `UV.x` Alpha 渐变，严禁拼接两个独立 Mesh 产生叠色暗带。
   - **近战打击与死亡解耦（`#21–#26`）**：打击模块仅处理受击回弹与破盾，不内嵌死亡淡出；致死时由外部拼接 `#12 6 片崩碎` 模块。

---

## 二、目录结构与 49 项预览文件映射

```text
motion-preview/
├── index.html                                  # 49 项单级 3D 检阅总台（4:3 统一视口 + 相机/重力控制）
├── README.md                                   # 本文件（开发对接入口指南）
├── VISUAL_SPEC.md                              # 完整视觉交互与动效参数规格书
└── previews/
    ├── stage_runtime.js                        # 公共运行时：OrbitCamera、PostMessage 桥接、evalUpwardLaunch 物理模块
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
    └── tactical_combat_preview.html            # #47–#49  战术与终局（长枪穿刺双格 / 军旗光环增幅 / 主将 10 片终局崩碎）
```

---

## 三、本地预览方式

在仓库根目录启动任意静态 HTTP 服务（避免 `file://` 下跨 `iframe` 通信受限）：

```bash
python -m http.server 8765
```

浏览器访问 `http://localhost:8765/index.html` 即可检阅全部 49 项动效。
