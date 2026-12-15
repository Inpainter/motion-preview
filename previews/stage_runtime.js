(function () {
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function clamp01(x) { return clamp(x, 0, 1); }

  // Inject shared responsive 4:3 stage styles for embedded & standalone modes
  const style = document.createElement('style');
  style.textContent = `
    * { box-sizing: border-box; }
    html, body {
      margin: 0; padding: 0; width: 100%; height: 100%;
      background: #14191f; color: #eef2f6;
      font-family: system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
    }
    body.pw-standalone {
      display: flex; flex-direction: column; align-items: center; justify-content: center;
      padding: 12px; overflow: hidden;
    }
    body.pw-embed {
      overflow: hidden;
    }
    .pw-wrap {
      width: 100%; max-width: 960px; display: flex; flex-direction: column; gap: 8px;
    }
    body.pw-embed .pw-wrap {
      max-width: none; width: 100%; height: 100%; gap: 0;
    }
    .pw-bar {
      display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 6px;
      background: #1b222a; border: 1px solid #2e3946; border-radius: 8px; padding: 6px 10px;
      font-size: 12px;
    }
    body.pw-embed .pw-bar {
      display: none !important;
    }
    .pw-grp { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
    .pw-bar button {
      background: #252f3a; color: #d8e1ea; border: 1px solid #384656; border-radius: 5px;
      padding: 4px 9px; font-size: 12px; cursor: pointer;
    }
    .pw-bar button:hover { border-color: #d8aa4c; color: #fff; }
    .pw-bar button.active { background: #d4a64a; color: #13171d; border-color: #f4d88c; font-weight: 700; }
    .pw-bar button.on { background: #2f3b47; color: #f6e3ae; border-color: #d4a64a; }
    .pw-stage {
      position: relative; width: 100%; aspect-ratio: 4 / 3;
      background: #171e26; border: 1px solid #2e3946; border-radius: 8px; overflow: hidden;
    }
    body.pw-embed .pw-stage {
      width: 100%; height: 100%; aspect-ratio: auto; border: 0; border-radius: 0;
    }
    .pw-stage canvas {
      display: block; width: 100%; height: 100%;
      image-rendering: pixelated; image-rendering: crisp-edges;
      cursor: grab; touch-action: none;
    }
    .pw-stage canvas.dragging { cursor: grabbing; }
    .pw-hud {
      position: absolute; pointer-events: none;
      background: rgba(14, 19, 25, 0.72); border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 5px; padding: 4px 8px; font-size: 11px; color: #cfd9e4;
      backdrop-filter: blur(2px);
    }
    .pw-hud-tl { top: 8px; left: 8px; max-width: 64%; line-height: 1.35; }
    .pw-hud-tr { top: 8px; right: 8px; font-family: monospace; color: #f5df9e; }
    .pw-hud-bl { bottom: 8px; left: 8px; font-family: monospace; color: #9db0c4; font-size: 10.5px; }
  `;
  document.head.appendChild(style);

  function parseParams() {
    const out = {};
    const collect = (str) => {
      if (!str) return;
      const clean = str.replace(/^[?#]/, '');
      for (const part of clean.split('&')) {
        if (!part) continue;
        const eq = part.indexOf('=');
        if (eq < 0) out[decodeURIComponent(part)] = '1';
        else out[decodeURIComponent(part.slice(0, eq))] = decodeURIComponent(part.slice(eq + 1));
      }
    };
    collect(window.location.search);
    collect(window.location.hash);
    return out;
  }

  const params = parseParams();
  const isEmbed = params.embed === '1' || window.self !== window.top;

  function applyBodyClass() {
    if (!document.body) return;
    document.body.classList.toggle('pw-embed', isEmbed);
    document.body.classList.toggle('pw-standalone', !isEmbed);
  }
  if (document.body) applyBodyClass();
  else window.addEventListener('DOMContentLoaded', applyBodyClass);

  // Orbit camera with higher default pitch (+8 deg), full 360 horizontal rotation, pitch slider sync, and zoom
  function createOrbitCamera(canvas, opts = {}) {
    const PITCH_BOOST = 0.14; // +8 deg higher top-down default across all previews
    const baseYaw = opts.yaw !== undefined ? opts.yaw : -0.34;
    const basePitch = clamp((opts.pitch !== undefined ? opts.pitch : 0.64) + PITCH_BOOST, 0.16, 1.38);
    const baseDist = opts.dist !== undefined ? opts.dist : 6.4;
    const targetZ = opts.targetZ !== undefined ? opts.targetZ : 0.20;
    const fovScale = opts.fovScale !== undefined ? opts.fovScale : 1.42;
    const centerY = opts.centerY !== undefined ? opts.centerY : 0.56;

    const initDYaw = params.dyaw ? (parseFloat(params.dyaw) * Math.PI / 180) : 0;
    const initDPitch = params.dpitch ? (parseFloat(params.dpitch) * Math.PI / 180) : 0;

    const state = {
      yaw: baseYaw + initDYaw,
      pitch: clamp(basePitch + initDPitch, 0.14, 1.42),
      dist: baseDist,
      target: { x: 0, y: 0, z: targetZ },
      shakeX: 0,
      shakeY: 0,
      pos: { x: 0, y: 0, z: 0 },
      fwd: { x: 0, y: 1, z: 0 },
      right: { x: 1, y: 0, z: 0 },
      up: { x: 0, y: 0, z: 1 }
    };

    function reportToParent() {
      if (window.parent && window.parent !== window) {
        const dYawDeg = Math.round(((state.yaw - baseYaw) * 180) / Math.PI);
        const dPitchDeg = Math.round(((state.pitch - basePitch) * 180) / Math.PI);
        try {
          window.parent.postMessage({ type: 'passwatch-cam-report', dYawDeg, dPitchDeg }, '*');
        } catch (_) {}
      }
    }

    function update() {
      const cp = Math.cos(state.pitch), sp = Math.sin(state.pitch);
      const sy = Math.sin(state.yaw), cy = Math.cos(state.yaw);
      state.pos.x = state.target.x + state.dist * cp * sy;
      state.pos.y = state.target.y - state.dist * cp * cy;
      state.pos.z = state.target.z + state.dist * sp;

      let fx = state.target.x - state.pos.x;
      let fy = state.target.y - state.pos.y;
      let fz = state.target.z - state.pos.z;
      const fl = Math.hypot(fx, fy, fz) || 1;
      fx /= fl; fy /= fl; fz /= fl;
      state.fwd = { x: fx, y: fy, z: fz };

      let rx = fy * 1 - fz * 0;
      let ry = fz * 0 - fx * 1;
      let rz = 0;
      const rl = Math.hypot(rx, ry, rz) || 1;
      rx /= rl; ry /= rl;
      state.right = { x: rx, y: ry, z: 0 };

      state.up = {
        x: ry * fz - rz * fy,
        y: rz * fx - rx * fz,
        z: rx * fy - ry * fx
      };
    }

    function project(wx, wy, wz) {
      const W = canvas.width, H = canvas.height;
      const dx = wx - state.pos.x;
      const dy = wy - state.pos.y;
      const dz = wz - state.pos.z;
      const vx = dx * state.right.x + dy * state.right.y + dz * state.right.z;
      const vy = dx * state.up.x + dy * state.up.y + dz * state.up.z;
      const vz = dx * state.fwd.x + dy * state.fwd.y + dz * state.fwd.z;
      const zSafe = Math.max(0.25, vz);
      const focal = H * fovScale;
      const s = focal / zSafe;
      return {
        x: W * 0.5 + vx * s + state.shakeX,
        y: H * centerY - vy * s + state.shakeY,
        vz: zSafe,
        s
      };
    }

    function unprojectFloor(sx, sy, planeZ = 0) {
      const W = canvas.width, H = canvas.height;
      const focal = H * fovScale;
      const nx = (sx - W * 0.5 - state.shakeX) / focal;
      const ny = (H * centerY + state.shakeY - sy) / focal;
      const dirX = state.fwd.x + nx * state.right.x + ny * state.up.x;
      const dirY = state.fwd.y + nx * state.right.y + ny * state.up.y;
      const dirZ = state.fwd.z + nx * state.right.z + ny * state.up.z;
      if (Math.abs(dirZ) < 1e-4) return { x: 0, y: 0, z: planeZ };
      const t = (planeZ - state.pos.z) / dirZ;
      return {
        x: state.pos.x + dirX * t,
        y: state.pos.y + dirY * t,
        z: planeZ
      };
    }

    function setPreset(name) {
      if (name === 'top') {
        state.yaw = baseYaw;
        state.pitch = 1.32;
        state.dist = baseDist * 1.03;
      } else if (name === 'low') {
        state.yaw = baseYaw - 0.16;
        state.pitch = 0.34;
        state.dist = baseDist * 0.96;
      } else {
        state.yaw = baseYaw;
        state.pitch = basePitch;
        state.dist = baseDist;
      }
      reportToParent();
    }

    function setOffsetDeg(dYawDeg, dPitchDeg) {
      state.yaw = baseYaw + (dYawDeg * Math.PI) / 180;
      state.pitch = clamp(basePitch + (dPitchDeg * Math.PI) / 180, 0.14, 1.42);
    }

    let dragging = false, moved = false, lastX = 0, lastY = 0;
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.button !== 2) return;
      dragging = true;
      moved = false;
      lastX = e.clientX;
      lastY = e.clientY;
      canvas.classList.add('dragging');
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      const rect = canvas.getBoundingClientRect();
      const sx = ((e.clientX - rect.left) / rect.width) * canvas.width;
      const sy = ((e.clientY - rect.top) / rect.height) * canvas.height;
      if (opts.onHover) opts.onHover(sx, sy, e);
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      if (Math.hypot(dx, dy) > 3) moved = true;
      lastX = e.clientX;
      lastY = e.clientY;
      state.yaw += dx * 0.009;
      state.pitch = clamp(state.pitch + dy * 0.008, 0.14, 1.42);
      reportToParent();
    });
    canvas.addEventListener('pointerup', (e) => {
      if (dragging) {
        dragging = false;
        canvas.classList.remove('dragging');
        if (!moved && opts.onClick) {
          const rect = canvas.getBoundingClientRect();
          const sx = ((e.clientX - rect.left) / rect.width) * canvas.width;
          const sy = ((e.clientY - rect.top) / rect.height) * canvas.height;
          opts.onClick(sx, sy, e);
        }
      }
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      state.dist = clamp(state.dist * (e.deltaY > 0 ? 1.07 : 0.93), 3.6, 12.5);
    }, { passive: false });

    update();
    return {
      state,
      update,
      project,
      unprojectFloor,
      setPreset,
      setOffsetDeg,
      hudText(timeScale, gravity) {
        const yawDeg = Math.round((state.yaw * 180) / Math.PI);
        const pitchDeg = Math.round((state.pitch * 180) / Math.PI);
        return `视角 yaw:${yawDeg}° pitch:${pitchDeg}° | 速:${timeScale.toFixed(2)}× | g:${gravity}`;
      }
    };
  }

  // Reusable upward-launch + true 360-deg double-sided flip + elastic bounce module
  // Used by upward_launch_preview (#37-#39) and tactical_combat_preview (#47 pierce)
  function evalUpwardLaunch(dt, opts = {}) {
    const mode = opts.mode || 'eruption';
    const g = opts.g || 24.0;
    const baseX = opts.baseX || 0;
    const baseY = opts.baseY || 0;
    const baseZ = opts.baseZ !== undefined ? opts.baseZ : 0.14;

    const peakZ = opts.peakZ !== undefined
      ? opts.peakZ
      : (mode === 'shockwave' ? 2.02 : (mode === 'pierce_flip' ? 1.85 : 1.92));
    const H1 = Math.max(0.4, peakZ - baseZ);
    const T_AIR = Math.sqrt((8 * H1) / g);
    const v0z = 0.5 * g * T_AIR;

    const H2 = mode === 'shatter' ? 0 : H1 * 0.11;
    const T_B2 = H2 > 0 ? Math.sqrt((8 * H2) / g) : 0;
    const v2z = H2 > 0 ? 0.5 * g * T_B2 : 0;
    const T_ACTIVE = T_AIR + T_B2;

    const knockX = opts.knockX !== undefined ? opts.knockX : (mode === 'shockwave' ? 0.34 : 0);
    const knockY = opts.knockY !== undefined ? opts.knockY : (mode === 'shockwave' ? -0.24 : 0);
    const flipSign = opts.flipSign !== undefined ? opts.flipSign : -1;

    const res = {
      gx: baseX,
      gy: baseY,
      gz: baseZ,
      pitchX: 0,
      rollY: 0,
      yawZ: 0,
      flash: 0,
      shake: 0,
      blastP: -1,
      landP: -1,
      shatterDt: -1,
      T_AIR,
      T_B2,
      T_ACTIVE,
      phase: 'idle'
    };

    if (dt < 0) return res;

    res.blastP = dt <= 0.52 ? (dt / 0.52) : -1;

    if (dt < T_AIR) {
      const u = dt / T_AIR;
      res.phase = 'air';
      res.gz = Math.max(baseZ, baseZ + v0z * dt - 0.5 * g * dt * dt);
      const slide = 1 - Math.pow(1 - u, 1.4);
      res.gx = baseX + knockX * slide;
      res.gy = baseY + knockY * slide;
      // Smooth full 360-degree flip: fast initial whip from below, clean readability across back-face zenith, crisp snap into landing
      const flipU = u < 0.5
        ? 0.5 * Math.pow(u * 2, 0.86)
        : 1 - 0.5 * Math.pow((1 - u) * 2, 1.16);
      res.pitchX = flipSign * flipU * Math.PI * 2;
      res.rollY = Math.sin(u * Math.PI) * (mode === 'shockwave' ? 0.48 : 0.24);
      res.yawZ = Math.sin(u * Math.PI) * (mode === 'shockwave' ? -0.34 : 0.16);
      res.flash = Math.max(0, 1 - dt / 0.16) * 0.78;
      if (dt < 0.14) res.shake = (1 - dt / 0.14) * 4.4;
    } else if (mode === 'shatter') {
      res.phase = 'shatter';
      res.gx = baseX + knockX;
      res.gy = baseY + knockY;
      res.gz = baseZ;
      res.shatterDt = dt - T_AIR;
      if (res.shatterDt < 0.18) res.shake = (1 - res.shatterDt / 0.18) * 5.2;
    } else if (dt < T_ACTIVE) {
      const bt = dt - T_AIR;
      const bu = bt / Math.max(1e-4, T_B2);
      res.phase = 'bounce';
      const returnK = Math.pow(1 - bu, 1.5);
      res.gx = baseX + knockX * returnK;
      res.gy = baseY + knockY * returnK;
      res.gz = Math.max(baseZ, baseZ + v2z * bt - 0.5 * g * bt * bt);
      res.pitchX = flipSign * Math.sin(bu * Math.PI) * 0.15;
      res.rollY = Math.sin(bu * Math.PI) * 0.08;
      res.landP = clamp01(bt / 0.36);
      if (bt < 0.12) res.shake = (1 - bt / 0.12) * 3.2;
    } else {
      const st = dt - T_ACTIVE;
      res.phase = 'settle';
      res.landP = st <= 0.32 ? clamp01((T_B2 + st) / 0.42) : -1;
    }

    return res;
  }

  function createHostBridge(handlers) {
    const state = {
      timeScale: params.speed ? parseFloat(params.speed) : 0.75,
      gravity: params.g ? parseFloat(params.g) : 24.0,
      autoLoop: params.loop !== undefined ? params.loop !== '0' : true,
      params
    };

    window.addEventListener('message', (e) => {
      const d = e.data;
      if (!d || typeof d !== 'object') return;
      if (d.type === 'passwatch-tune') {
        if (typeof d.timeScale === 'number') state.timeScale = d.timeScale;
        if (typeof d.gravity === 'number') state.gravity = d.gravity;
        if (typeof d.autoLoop === 'boolean') state.autoLoop = d.autoLoop;
        if (handlers.onTune) handlers.onTune(state);
      } else if (d.type === 'passwatch-cam-offset') {
        if (handlers.onCamOffset) handlers.onCamOffset(d.dYawDeg || 0, d.dPitchDeg || 0);
      } else if (d.type === 'passwatch-cmd') {
        if (d.cmd === 'replay' && handlers.onReplay) handlers.onReplay();
        if (d.cmd === 'cam' && handlers.onCam) handlers.onCam(d.preset);
      }
    });

    return state;
  }

  window.PasswatchStage = {
    params,
    isEmbed,
    createOrbitCamera,
    createHostBridge,
    evalUpwardLaunch
  };
})();
