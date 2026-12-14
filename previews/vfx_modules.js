(function () {
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function clamp01(x) { return clamp(x, 0, 1); }
  function easeOutCubic(x) { return 1 - Math.pow(1 - x, 3); }
  function easeInCubic(x) { return x * x * x; }
  function easeInOutQuad(x) { return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; }

  // =========================================================================
  // Passwatch 4-Track Atomic Motion & VFX Modules (Godot 4.7 MotionRig契约)
  // Track 1: Delivery  (起手与弹道投射 -> 输出 t_hit / 冲击向量 / 攻击者位姿)
  // Track 2: Impact    (命中定帧 / 冲击波 / 格挡碎裂 / 治疗爆发 -> 纯空间VFX)
  // Track 3: Reaction  (受击物理响应: 阻尼回弹 / 360°抛翻 / 滑退微弹 -> 输出接管位姿)
  // Track 4: Outcome   (终局与状态: 6片崩碎 / 10片终局崩碎 / 晶化 / 冻结 / 吸血 / 复生)
  // =========================================================================

  const DELIVERY_DEFS = {
    none: { label: '无起手（原地触发）', tHit: 0.14 },
    melee_light: { label: 'M_Lunge · 轻击突进', tHit: 0.285 },
    melee_heavy: { label: 'M_Lunge · 重击猛砸', tHit: 0.54 },
    pierce_dash: { label: 'M_PierceDash · 穿刺穿越突刺', tHit: 0.54 },
    ranged_laser: { label: 'M_Beam · 远程像素激光', tHit: 0.34 },
    dragon_breath: { label: 'M_Beam · 龙息火焰锥流', tHit: 0.42 },
    fireball_lob: { label: 'M_Projectile · 巨大火球高抛', tHit: 0.86 },
    orbital_beam: { label: 'M_Beam · 天基轨道激光', tHit: 0.48 },
    heal_arc: { label: 'M_HealArc · 翠金治疗光弧', tHit: 0.34 }
  };

  const IMPACT_DEFS = {
    none: { label: '无额外命中场效' },
    hit_medium: { label: 'I_Shockwave · 中击十字斩 + 定帧', hitStop: 0.065, shake: 4.0 },
    hit_heavy: { label: 'I_Shockwave · 重击双环波 + 长定帧', hitStop: 0.105, shake: 6.2 },
    fire_blast: { label: 'I_Shockwave · 烈焰爆裂云 + 余烬', hitStop: 0.065, shake: 6.4 },
    shield_break: { label: 'I_ShieldBlock · 浮空金盾格挡碎裂', hitStop: 0.070, shake: 3.6 },
    heal_burst: { label: 'I_HealBurst · 翠金回春波 + 十字星屑', hitStop: 0, shake: 0 }
  };

  const REACTION_DEFS = {
    none: { label: '无位移响应（静止受击）' },
    recoil: { label: 'R_Recoil · 重心吃劲后仰阻尼回弹', dur: 0.44 },
    upward_flip: { label: 'R_UpwardFlip · 360° 真双面抛翻' },
    bounce_slide: { label: 'R_BounceSlide · 冲量低空滑退微弹', dur: 0.48 }
  };

  const OUTCOME_DEFS = {
    none: { label: '无终局/状态追加（存活）' },
    shatter_6: { label: 'O_Shatter6 · 6 片厚金属边物理崩碎' },
    shatter_10: { label: 'O_Shatter10 · 主将 10 片慢动作终局崩碎' },
    freeze: { label: 'O_Freeze · 8 边形双脊切面结冰' },
    lifesteal: { label: 'O_Lifesteal · 7 缕绯红-亮金吸血回流' },
    reborn: { label: 'O_Reborn · 6 片崩碎 → 全息重构复活' }
  };

  // Track 1: Evaluate attacker / projectile delivery
  function evalDelivery(id, t, ctx) {
    const { sx, sy, tx, ty, g } = ctx;
    const dx = tx - sx, dy = ty - sy;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist, uy = dy / dist;
    const aimYaw = Math.atan2(dy, dx) - Math.PI * 0.5;

    const out = {
      id,
      tHit: 0.14,
      ax: sx, ay: sy, az: 0.14,
      apitch: 0, aroll: 0, ayaw: 0,
      aFlash: 0, aFlashCol: '255,244,210',
      dirX: ux, dirY: uy,
      projectile: null,
      beam: null,
      healArc: null,
      frontFlipDt: -1 // used by pierce_dash to launch front-row decoy
    };

    if (id === 'none') {
      out.tHit = 0.14;
      return out;
    }

    if (id === 'melee_light' || id === 'melee_heavy') {
      const heavy = id === 'melee_heavy';
      const tLift = heavy ? 0.26 : 0.14;
      const tHold = heavy ? 0.17 : 0.06;
      const tDash = heavy ? 0.11 : 0.085;
      const liftZ = heavy ? 0.96 : 0.46;
      const tHit = tLift + tHold + tDash;
      out.tHit = tHit;
      const stopX = tx - ux * 0.78, stopY = ty - uy * 0.78;

      if (t < tLift) {
        const u = easeOutCubic(t / tLift);
        out.az = 0.14 + liftZ * u;
        out.ayaw = aimYaw * u;
        out.apitch = (heavy ? -0.22 : -0.10) * u;
      } else if (t < tLift + tHold) {
        const u = (t - tLift) / tHold;
        out.az = 0.14 + liftZ + (heavy ? 0.06 : 0.02) * Math.sin(u * Math.PI * 0.5);
        out.ayaw = aimYaw;
        out.apitch = heavy ? -0.26 : -0.12;
      } else if (t < tHit) {
        const u = easeInCubic((t - tLift - tHold) / tDash);
        out.ax = sx + (stopX - sx) * u;
        out.ay = sy + (stopY - sy) * u;
        out.az = (0.14 + liftZ) * (1 - u) + 0.24 * u;
        out.ayaw = aimYaw;
        out.apitch = (heavy ? -0.26 : -0.12) * (1 - u) + (heavy ? 0.24 : 0.12) * u;
      } else if (t < tHit + 0.08) {
        out.ax = stopX; out.ay = stopY; out.az = 0.24;
        out.ayaw = aimYaw; out.apitch = heavy ? 0.24 : 0.12;
      } else {
        const u = easeInOutQuad(clamp01((t - tHit - 0.08) / 0.28));
        out.ax = stopX * (1 - u) + sx * u;
        out.ay = stopY * (1 - u) + sy * u;
        out.az = 0.24 * (1 - u) + 0.14 * u + Math.sin(u * Math.PI) * 0.22;
        out.ayaw = aimYaw * (1 - u);
        out.apitch = (heavy ? 0.24 : 0.12) * (1 - u);
      }
      return out;
    }

    if (id === 'pierce_dash') {
      // Two-stage physical pierce: 0.34s launches front blocker, 0.54s passes through front tile to hit rear target
      const tFront = 0.34;
      const tHit = 0.54;
      out.tHit = tHit;
      const mx = (sx + tx) * 0.5, my = (sy + ty) * 0.5;
      const stopX = tx - ux * 0.74, stopY = ty - uy * 0.74;
      out.frontFlipDt = t - tFront;

      if (t < 0.22) {
        const u = easeOutCubic(t / 0.22);
        out.az = 0.14 + 0.74 * u;
        out.ayaw = aimYaw * u;
        out.apitch = -0.20 * u;
      } else if (t < tFront) {
        const u = easeInCubic((t - 0.22) / (tFront - 0.22));
        out.ax = sx + (mx - ux * 0.55 - sx) * u;
        out.ay = sy + (my - uy * 0.55 - sy) * u;
        out.az = 0.88 * (1 - u) + 0.28 * u;
        out.ayaw = aimYaw;
        out.apitch = 0.18;
      } else if (t < tHit) {
        const u = easeInOutQuad((t - tFront) / (tHit - tFront));
        const p0x = mx - ux * 0.55, p0y = my - uy * 0.55;
        out.ax = p0x + (stopX - p0x) * u;
        out.ay = p0y + (stopY - p0y) * u;
        out.az = 0.28;
        out.ayaw = aimYaw;
        out.apitch = 0.22;
      } else if (t < tHit + 0.08) {
        out.ax = stopX; out.ay = stopY; out.az = 0.28;
        out.ayaw = aimYaw; out.apitch = 0.22;
      } else {
        const u = easeInOutQuad(clamp01((t - tHit - 0.08) / 0.32));
        out.ax = stopX * (1 - u) + sx * u + Math.sin(u * Math.PI) * (-uy * 0.42);
        out.ay = stopY * (1 - u) + sy * u + Math.sin(u * Math.PI) * (ux * 0.42);
        out.az = 0.28 * (1 - u) + 0.14 * u + Math.sin(u * Math.PI) * 0.34;
        out.ayaw = aimYaw * (1 - u);
        out.apitch = 0.22 * (1 - u);
      }
      return out;
    }

    if (id === 'ranged_laser' || id === 'dragon_breath') {
      const isDragon = id === 'dragon_breath';
      const tHit = isDragon ? 0.42 : 0.34;
      const beamDur = isDragon ? 0.52 : 0.24;
      out.tHit = tHit;
      if (t < 0.22) {
        const u = easeOutCubic(t / 0.22);
        out.az = 0.14 + (isDragon ? 0.78 : 0.62) * u;
        out.ayaw = aimYaw * u;
        out.apitch = -0.18 * u;
        out.aFlash = u * 0.45;
        out.aFlashCol = isDragon ? '255,180,84' : '150,242,255';
      } else if (t < tHit + beamDur) {
        out.az = isDragon ? 0.92 : 0.76;
        out.ayaw = aimYaw;
        out.apitch = isDragon ? 0.14 : -0.10;
        if (t >= tHit) {
          out.beam = {
            kind: isDragon ? 'dragon' : 'laser',
            u: clamp01((t - tHit) / beamDur),
            x0: sx + ux * 0.42, y0: sy + uy * 0.42, z0: out.az + 0.05,
            x1: tx, y1: ty, z1: 0.24
          };
        }
      } else {
        const u = easeInOutQuad(clamp01((t - tHit - beamDur) / 0.26));
        out.az = (isDragon ? 0.92 : 0.76) * (1 - u) + 0.14 * u;
        out.ayaw = aimYaw * (1 - u);
      }
      return out;
    }

    if (id === 'orbital_beam') {
      const tHit = 0.48;
      out.tHit = tHit;
      if (t < 0.28) {
        out.az = 0.14 + easeOutCubic(t / 0.28) * 0.32;
        out.aFlash = (t / 0.28) * 0.45;
        out.aFlashCol = '170,240,255';
      } else if (t < 0.96) {
        out.az = 0.46;
      } else {
        const u = easeInOutQuad(clamp01((t - 0.96) / 0.26));
        out.az = 0.46 * (1 - u) + 0.14 * u;
      }
      if (t >= tHit && t <= tHit + 0.48) {
        out.beam = {
          kind: 'orbital',
          u: (t - tHit) / 0.48,
          x0: tx, y0: ty, z0: 5.0,
          x1: tx, y1: ty, z1: 0.14
        };
      }
      return out;
    }

    if (id === 'fireball_lob') {
      const z0 = 0.96, z1 = 0.24, apexZ = 2.52;
      const vz0 = Math.sqrt(2 * g * Math.max(0.2, apexZ - z0));
      const tFlight = vz0 / g + Math.sqrt(2 * Math.max(0.2, apexZ - z1) / g);
      const chargeT = 0.28;
      const tHit = chargeT + tFlight;
      out.tHit = tHit;

      if (t < chargeT) {
        const u = easeOutCubic(t / chargeT);
        out.az = 0.14 + 0.56 * u;
        out.ayaw = aimYaw * u;
        out.apitch = -0.20 * u;
        out.aFlash = u * 0.4;
        out.aFlashCol = '255,180,96';
        out.projectile = {
          kind: 'fireball', phase: 'charge',
          x: sx + ux * 0.28, y: sy + uy * 0.28, z: 0.38 + u * 0.58,
          scale: 0.28 + u * 0.82, trail: []
        };
      } else if (t <= tHit) {
        const ft = t - chargeT;
        const u = ft / tFlight;
        const x0 = sx + ux * 0.28, y0 = sy + uy * 0.28;
        const fx = x0 + (tx - x0) * u;
        const fy = y0 + (ty - y0) * u;
        const fz = Math.max(z1, z0 + vz0 * ft - 0.5 * g * ft * ft);
        const trail = [];
        for (let k = 1; k <= 10; k++) {
          const tft = Math.max(0, ft - k * 0.022);
          const tu = tft / tFlight;
          trail.push({
            x: x0 + (tx - x0) * tu,
            y: y0 + (ty - y0) * tu,
            z: Math.max(z1, z0 + vz0 * tft - 0.5 * g * tft * tft),
            k
          });
        }
        out.az = 0.70 * (1 - clamp01(ft / 0.28)) + 0.14 * clamp01(ft / 0.28);
        out.ayaw = aimYaw * (1 - clamp01(ft / 0.28));
        out.projectile = { kind: 'fireball', phase: 'fly', x: fx, y: fy, z: fz, scale: 1.12, trail };
      } else if (t - tHit < 0.14) {
        const cu = (t - tHit) / 0.14;
        out.projectile = { kind: 'fireball', phase: 'core', x: tx, y: ty, z: 0.26 + cu * 0.16, scale: 1.25 + cu * 0.5, trail: [] };
      }
      return out;
    }

    if (id === 'heal_arc') {
      const tHit = 0.34;
      out.tHit = tHit;
      if (t < 0.20) {
        const u = easeOutCubic(t / 0.20);
        out.az = 0.14 + 0.34 * u;
        out.ayaw = aimYaw * u;
        out.aFlash = u * 0.45;
        out.aFlashCol = '255,244,186';
      } else {
        const u = easeInOutQuad(clamp01((t - 0.20) / 0.28));
        out.az = 0.48 * (1 - u) + 0.14 * u;
        out.ayaw = aimYaw * (1 - u);
      }
      if (t > 0.03 && t < 0.54) {
        out.healArc = {
          headU: clamp01((t - 0.03) / (tHit - 0.03)),
          tailU: t <= tHit ? 0 : easeInOutQuad(clamp01((t - tHit) / 0.20)),
          x0: sx, y0: sy, x1: tx, y1: ty
        };
      }
      return out;
    }

    return out;
  }

  // Track 3: Evaluate physical target reaction (outputs live pose for Track 4 Outcome handoff)
  function evalReaction(id, hitDt, ctx) {
    const { tx, ty, dirX, dirY, g, intensity = 1.0 } = ctx;
    const baseZ = 0.14;
    const out = {
      gx: tx, gy: ty, gz: baseZ,
      pitchX: 0, rollY: 0, yawZ: 0,
      flash: 0, flashCol: '255,244,210',
      shake: 0, landP: -1,
      handoffDt: 0, // elapsed time when Outcome (e.g. shatter) takes over
      readyForOutcome: hitDt >= 0,
      dur: 0.44
    };

    if (hitDt < 0) {
      out.readyForOutcome = false;
      return out;
    }

    if (id === 'none') {
      out.flash = hitDt < 0.16 ? (1 - hitDt / 0.16) * 0.72 : 0;
      out.handoffDt = hitDt;
      return out;
    }

    if (id === 'recoil') {
      // Heavy-slab damped physical recoil:
      // 1) 0..0.06s Hit-stop compression + snap whip back (front edge kicks up, rear edge digs in)
      // 2) 0.06..0.24s Decelerating slide to peak displacement + micro-shudder (damped 28Hz vibration)
      // 3) 0.24..0.44s Damped magnetic return + crisp double-tap settle onto stone tile (no symmetric sine float)
      const dur = 0.44;
      const scale = clamp(intensity, 0.55, 1.45);
      const maxSlide = 0.34 * scale;
      const maxTilt = 0.42 * scale;
      const peakT = 0.11;
      out.dur = dur;

      if (hitDt < dur) {
        let slideK = 0;
        let tiltK = 0;
        let liftZ = 0;
        let shudder = 0;

        if (hitDt < 0.045) {
          // Instant impulse snap (fast attack, slight downward compression before front edge lifts)
          const u = easeOutCubic(hitDt / 0.045);
          slideK = 0.62 * u;
          tiltK = 0.85 * u;
          liftZ = 0.035 * u;
          shudder = Math.sin(hitDt * 240) * 0.032 * scale;
        } else if (hitDt < peakT) {
          // Momentum carry to peak with high-frequency structural shudder
          const u = easeOutCubic((hitDt - 0.045) / (peakT - 0.045));
          slideK = 0.62 + 0.38 * u;
          tiltK = 0.85 + 0.15 * u;
          liftZ = 0.035 + 0.045 * u;
          shudder = Math.sin(hitDt * 220) * 0.024 * (1 - u * 0.5) * scale;
        } else if (hitDt < 0.32) {
          // Damped return to board with slight forward overshoot
          const u = (hitDt - peakT) / (0.32 - peakT);
          const ease = easeInOutQuad(u);
          slideK = (1 - ease) - Math.sin(u * Math.PI) * 0.08;
          tiltK = (1 - ease) - Math.sin(u * Math.PI) * 0.16;
          liftZ = 0.08 * (1 - u);
        } else {
          // Crisp secondary front-edge clack on tile ("啪-嗒" micro-bounce)
          const u = (hitDt - 0.32) / (dur - 0.32);
          const bounceEnv = Math.sin(u * Math.PI) * (1 - u);
          slideK = -0.04 * (1 - u);
          tiltK = -0.10 * bounceEnv;
          liftZ = 0.022 * bounceEnv;
          out.landP = clamp01(u * 1.4);
        }

        // Cross-axis asymmetric twist so card feels like a real rigid slab struck off-center
        const twist = Math.sin(Math.min(1, hitDt / 0.24) * Math.PI) * 0.13 * scale;
        out.gx = tx + dirX * (slideK * maxSlide) - dirY * shudder;
        out.gy = ty + dirY * (slideK * maxSlide) + dirX * shudder;
        out.gz = baseZ + Math.max(0, liftZ);
        out.pitchX = -dirY * (tiltK * maxTilt);
        out.rollY = dirX * (tiltK * maxTilt * 0.85);
        out.yawZ = (dirX * 0.5 - dirY * 0.5) * twist;

        // Two-stage hit flash: searing hot-white core (0..0.06s) -> warm ember decay (0.06..0.18s)
        if (hitDt < 0.06) {
          out.flash = 0.96;
          out.flashCol = '255,252,240';
        } else if (hitDt < 0.18) {
          out.flash = (1 - (hitDt - 0.06) / 0.12) * 0.58;
          out.flashCol = '255,186,92';
        }

        out.readyForOutcome = hitDt >= peakT;
        out.handoffDt = Math.max(0, hitDt - peakT);
      } else {
        out.readyForOutcome = true;
        out.handoffDt = hitDt - peakT;
      }
      return out;
    }

    if (id === 'bounce_slide') {
      const dur = 0.48;
      out.dur = dur;
      if (hitDt < dur) {
        const u = hitDt / dur;
        const slide = easeOutCubic(Math.min(1, u * 1.4)) * (1 - Math.max(0, u - 0.55) / 0.45 * 0.55);
        const hop = Math.sin(Math.min(1, u * 1.35) * Math.PI) * 0.32;
        out.gx = tx + dirX * slide * 0.42;
        out.gy = ty + dirY * slide * 0.42;
        out.gz = baseZ + hop;
        out.pitchX = -dirY * Math.sin(u * Math.PI) * 0.42;
        out.rollY = dirX * Math.sin(u * Math.PI) * 0.34;
        out.flash = hitDt < 0.16 ? (1 - hitDt / 0.16) * 0.85 : 0;
        out.landP = u > 0.68 ? clamp01((u - 0.68) / 0.32) : -1;
        out.readyForOutcome = u >= 0.68;
        out.handoffDt = Math.max(0, hitDt - dur * 0.68);
      } else {
        out.readyForOutcome = true;
        out.handoffDt = hitDt - dur * 0.68;
      }
      return out;
    }

    if (id === 'upward_flip') {
      const launch = window.PasswatchStage.evalUpwardLaunch(hitDt, {
        mode: 'shockwave',
        g,
        baseX: tx,
        baseY: ty,
        baseZ,
        peakZ: 1.94,
        knockX: dirX * 0.28,
        knockY: dirY * 0.28,
        flipSign: -1
      });
      out.gx = launch.gx;
      out.gy = launch.gy;
      out.gz = launch.gz;
      out.pitchX = launch.pitchX;
      out.rollY = launch.rollY;
      out.yawZ = launch.yawZ;
      out.flash = launch.flash;
      out.shake = launch.shake;
      out.landP = launch.landP;
      out.dur = launch.T_ACTIVE;
      // Outcome (e.g. shatter) seamlessly takes over on ground slam (hitDt >= T_AIR)
      out.readyForOutcome = hitDt >= launch.T_AIR;
      out.handoffDt = Math.max(0, hitDt - launch.T_AIR);
      return out;
    }

    return out;
  }

  window.PasswatchVFXModules = {
    DELIVERY_DEFS,
    IMPACT_DEFS,
    REACTION_DEFS,
    OUTCOME_DEFS,
    evalDelivery,
    evalReaction
  };
})();
