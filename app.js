/* 教室漫游 — 一个根据参考视频做的 3D 教室场景。
   第一版：无人物，第一人称自由转头 + WASD 走动 + 视角快捷切换。
   纯 three.js r128，所有贴图由 Canvas 现场绘制，不依赖外部图片。 */
(function () {
  'use strict';

  var ROOM = { w: 9.6, d: 8.0, h: 3.0 };
  var LEFT = -ROOM.w / 2, RIGHT = ROOM.w / 2, FRONT = -ROOM.d / 2, BACK = ROOM.d / 2;
  var EYE = 1.58;
  var coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  var shadows = !coarse;
  var container = document.getElementById('scene');
  var loader = document.getElementById('loader');
  var fade = document.getElementById('fade');
  var autoBtn = document.getElementById('auto');
  var params = new URLSearchParams(location.search);
  var still = params.get('still') === '1';
  window.addEventListener('error', function (ev) {
    try { document.body.setAttribute('data-jserr', String(ev.message) + ' @' + ev.lineno + ':' + ev.colno); } catch (e) {}
  });

  /* ---------- 小工具 ---------- */
  var seed = 20241231;
  function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
  function rr(a, b) { return a + (b - a) * rnd(); }
  function pick(arr) { return arr[Math.floor(rnd() * arr.length)]; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  function roundRectPath(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function star(ctx, cx, cy, r, rot) {
    ctx.beginPath();
    for (var i = 0; i < 10; i++) {
      var a = (rot || 0) + i * Math.PI / 5;
      var rad = i % 2 ? r * 0.42 : r;
      var px = cx + Math.sin(a) * rad;
      var py = cy - Math.cos(a) * rad;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  }

  /* ---------- 渲染器 ---------- */
  var renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  } catch (err) {
    var h2 = document.querySelector('.loader-card h2');
    if (h2) h2.textContent = '浏览器不支持 WebGL';
    var p = document.querySelector('.loader-card p');
    if (p) p.textContent = '请换用新版 Chrome / Edge 打开这个页面';
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.98;
  renderer.shadowMap.enabled = shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.setAttribute('aria-label', '教室三维场景，拖动可以转动视角');
  container.appendChild(renderer.domElement);

  var scene = new THREE.Scene();
  scene.background = new THREE.Color(0xd8e8f5);
  var camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.04, 50);
  camera.rotation.order = 'YXZ';

  var maxAniso = renderer.capabilities.getMaxAnisotropy();

  /* ---------- Canvas 贴图 ---------- */
  function makeTexture(w, h, draw, wrap) {
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    var ctx = c.getContext('2d');
    draw(ctx, w, h);
    var t = new THREE.CanvasTexture(c);
    t.encoding = THREE.sRGBEncoding;
    t.anisotropy = maxAniso;
    if (wrap) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
    return t;
  }

  function vtext(ctx, text, x, y, size, color, lineHeight, font) {
    ctx.save();
    ctx.fillStyle = color;
    ctx.font = size + 'px ' + (font || '"KaiTi","STKaiti","FangSong","SimSun",serif');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    var line = lineHeight || size * 1.08;
    var chars = Array.from(text);
    for (var i = 0; i < chars.length; i++) {
      ctx.fillText(chars[i], x, y + i * line);
    }
    ctx.restore();
  }

  /* 地板 */
  var floorTex = makeTexture(1024, 1024, function (ctx, w, h) {
    ctx.fillStyle = '#c3c0b5';
    ctx.fillRect(0, 0, w, h);
    var n = 4, s = w / n;
    for (var i = 0; i < n; i++) {
      for (var j = 0; j < n; j++) {
        var v = Math.round(rr(-7, 7));
        ctx.fillStyle = 'rgb(' + (196 + v) + ',' + (193 + v) + ',' + (183 + v) + ')';
        ctx.fillRect(i * s + 2, j * s + 2, s - 4, s - 4);
      }
    }
    ctx.strokeStyle = 'rgba(102,98,88,.42)';
    ctx.lineWidth = 4;
    for (var k = 0; k <= n; k++) {
      ctx.beginPath(); ctx.moveTo(k * s, 0); ctx.lineTo(k * s, h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, k * s); ctx.lineTo(w, k * s); ctx.stroke();
    }
    for (var q = 0; q < 7000; q++) {
      var g = rnd() < 0.5 ? 255 : 30;
      ctx.fillStyle = 'rgba(' + g + ',' + g + ',' + g + ',' + rr(0.015, 0.055) + ')';
      ctx.fillRect(rnd() * w, rnd() * h, rr(1, 3), rr(1, 3));
    }
  }, true);
  floorTex.repeat.set(ROOM.w / 2.4, ROOM.d / 2.4);

  /* 吊顶方格 */
  var ceilTex = makeTexture(1024, 1024, function (ctx, w, h) {
    ctx.fillStyle = '#f1f1ed';
    ctx.fillRect(0, 0, w, h);
    var n = 4, s = w / n;
    for (var i = 0; i < n; i++) {
      for (var j = 0; j < n; j++) {
        ctx.fillStyle = (i + j) % 2 ? '#f4f4f0' : '#eeeeea';
        ctx.fillRect(i * s + 4, j * s + 4, s - 8, s - 8);
      }
    }
    ctx.strokeStyle = '#b8bbb9';
    ctx.lineWidth = 5;
    for (var k = 0; k <= n; k++) {
      ctx.beginPath(); ctx.moveTo(k * s, 0); ctx.lineTo(k * s, h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, k * s); ctx.lineTo(w, k * s); ctx.stroke();
    }
  }, true);
  ceilTex.repeat.set(ROOM.w / 2.4, ROOM.d / 2.4);

  /* 窗外 */
  var outsideTex = makeTexture(1024, 512, function (ctx, w, h) {
    var sky = ctx.createLinearGradient(0, 0, 0, h * 0.55);
    sky.addColorStop(0, '#96c7ee');
    sky.addColorStop(1, '#dff0fb');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    // 太阳和云
    ctx.fillStyle = 'rgba(255,247,202,.72)';
    ctx.beginPath(); ctx.arc(w * 0.76, h * 0.22, 54, 0, Math.PI * 2); ctx.fill();
    for (var i = 0; i < 7; i++) {
      var cx = rr(0, w), cy = rr(18, h * 0.36), cw = rr(50, 110);
      ctx.fillStyle = 'rgba(255,255,255,' + rr(0.35, 0.72) + ')';
      ctx.beginPath();
      ctx.ellipse(cx, cy, cw, rr(13, 24), 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // 对面的教学楼
    ctx.fillStyle = '#d8d3c6';
    ctx.fillRect(0, h * 0.43, w, h * 0.57);
    ctx.fillStyle = '#b8b1a2';
    ctx.fillRect(0, h * 0.43, w, 20);
    ctx.fillStyle = 'rgba(255,255,255,.32)';
    for (var p = 0; p < 5; p++) ctx.fillRect(p * w / 5, h * 0.44, 6, h * 0.56);
    var cols = 10, rows = 5;
    var left = 30, top = h * 0.48;
    var gw = (w - 60) / cols, gh = h * 0.44 / rows;
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        var wx = left + c * gw + gw * 0.18;
        var wy = top + r * gh + gh * 0.2;
        var ww = gw * 0.64, wh = gh * 0.6;
        ctx.fillStyle = 'rgba(246,244,238,.94)';
        ctx.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
        var wg = ctx.createLinearGradient(0, wy, 0, wy + wh);
        wg.addColorStop(0, '#7fa4bf');
        wg.addColorStop(1, '#4e6d85');
        ctx.fillStyle = wg;
        ctx.fillRect(wx, wy, ww, wh);
        ctx.fillStyle = 'rgba(255,255,255,.26)';
        ctx.fillRect(wx + 4, wy + 4, ww * 0.35, wh * 0.27);
        ctx.strokeStyle = 'rgba(246,244,238,.9)';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(wx + ww / 2, wy); ctx.lineTo(wx + ww / 2, wy + wh); ctx.stroke();
      }
    }
    // 楼顶红幅
    ctx.fillStyle = '#bf2a22';
    ctx.fillRect(w * 0.35, h * 0.435, w * 0.30, 20);
    ctx.fillStyle = 'rgba(255,240,200,.72)';
    ctx.fillRect(w * 0.38, h * 0.442, w * 0.24, 6);
    // 地面和树
    ctx.fillStyle = '#b4ae9f';
    ctx.fillRect(0, h * 0.9, w, h * 0.1);
    for (var t = 0; t < 16; t++) {
      var tx = rr(0, w), ty = h - rr(8, 38), tr = rr(16, 28);
      ctx.fillStyle = '#7b6046';
      ctx.fillRect(tx - 3, ty - tr * 1.2, 6, tr * 1.4);
      for (var q = 0; q < 3; q++) {
        ctx.fillStyle = ['#5f8c4e', '#739d59', '#4f7c46'][q];
        ctx.beginPath();
        ctx.arc(tx + rr(-tr * 0.55, tr * 0.55), ty - tr * (1.1 + q * 0.42), tr * rr(0.7, 0.95), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });

  /* 后墙班级文化板 */
  var panelTexts = [
    ['为学须先立志', '国家就有前途', '民族就有希望', '青年一代有理想'],
    ['自觉树立和践行', '社会主义核心价值观', '自觉用中华优秀传统文化', '启示心灵追求更有高度'],
    ['努力学习掌握', '科学文化知识和专业技能', '练就过硬本领', '以创新创造贡献国家'],
    ['青年一代有理想', '有本领有担当', '国家就有前途', '民族就有希望'],
    ['马克思主义立场观点方法', '增强做中国人的志气骨气底气', '不负韶华不负时代', '为实现中国梦而奋斗']
  ];
  function makePanelTexture(idx) {
    return makeTexture(640, 896, function (ctx, w, h) {
      ctx.fillStyle = '#fbf7ec';
      ctx.fillRect(0, 0, w, h);
      var grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, 'rgba(255,255,255,.35)');
      grad.addColorStop(1, 'rgba(213,190,146,.14)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      // 红色上下边
      ctx.fillStyle = '#c1261c';
      ctx.fillRect(0, 0, w, 82);
      ctx.fillRect(0, h - 62, w, 62);
      ctx.fillStyle = '#e9b94b';
      ctx.fillRect(0, 82, w, 5);
      ctx.fillRect(0, h - 67, w, 5);
      // 左右红线
      ctx.fillStyle = '#c94037';
      ctx.fillRect(14, 104, 3, h - 192);
      ctx.fillRect(w - 17, 104, 3, h - 192);
      // 顶部白色小牌
      ctx.fillStyle = '#fff4d9';
      roundRectPath(ctx, w / 2 - 42, 8, 84, 66, 6); ctx.fill();
      ctx.fillStyle = '#b4231b';
      ctx.font = 'bold 46px "Microsoft YaHei","SimHei",sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(['德', '智', '体', '美', '劳'][idx % 5], w / 2, 42);
      // 竖排正文
      var cols = panelTexts[idx % panelTexts.length];
      var startX = w - 95;
      var step = (w - 190) / Math.max(1, cols.length - 1);
      for (var i = 0; i < cols.length; i++) {
        vtext(ctx, cols[i], startX - i * step, 130, 37, 'rgba(44,34,26,.88)', 40);
      }
      // 右下角小印章
      ctx.fillStyle = 'rgba(190,36,27,.88)';
      ctx.fillRect(w - 78, h - 132, 34, 34);
      ctx.fillStyle = 'rgba(255,244,220,.8)';
      ctx.fillRect(w - 70, h - 124, 18, 18);
      // 底部金色字
      ctx.fillStyle = 'rgba(255,236,196,.92)';
      ctx.font = 'bold 28px "Microsoft YaHei","SimHei",sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('班 级 文 化', w / 2, h - 30);
    });
  }

  /* 前墙红字标语 */
  var sloganTex = makeTexture(2048, 400, function (ctx, w, h) {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#c82019';
    ctx.font = '900 126px "STKaiti","KaiTi","FangSong","SimSun",serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('立大志', 330, 95);
    ctx.fillText('成大才', 330, 285);
    ctx.fillText('明大德', 1718, 95);
    ctx.fillText('担大任', 1718, 285);
    // 国旗
    var fx = 860, fy = 90, fw = 330, fh = 198;
    ctx.fillStyle = '#de2910';
    ctx.fillRect(fx, fy, fw, fh);
    ctx.fillStyle = '#ffde00';
    star(ctx, fx + 72, fy + 68, 38, 0);
    star(ctx, fx + 155, fy + 38, 14, 0.2);
    star(ctx, fx + 195, fy + 78, 14, 0.4);
    star(ctx, fx + 194, fy + 130, 14, 0.15);
    star(ctx, fx + 153, fy + 163, 14, 0.35);
  });

  /* 黑板 */
  var chalkTex = makeTexture(1200, 512, function (ctx, w, h) {
    var grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#234d3d');
    grad.addColorStop(1, '#173c31');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    // 粉笔灰
    for (var i = 0; i < 90; i++) {
      ctx.fillStyle = 'rgba(255,255,255,' + rr(0.01, 0.045) + ')';
      ctx.beginPath();
      ctx.ellipse(rr(0, w), rr(0, h), rr(14, 80), rr(5, 26), rr(-0.4, 0.4), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(235,235,220,.9)';
    ctx.fillStyle = 'rgba(242,242,228,.93)';
    ctx.font = 'bold 170px "KaiTi","STKaiti","FangSong","SimSun",serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('元旦快乐', 430, 230);
    ctx.font = 'bold 86px "KaiTi","STKaiti","FangSong","SimSun",serif';
    ctx.fillText('2024', 920, 200);
    ctx.font = '56px "KaiTi","STKaiti","FangSong","SimSun",serif';
    ctx.fillText('新年快乐', 940, 310);
    // 星星和小爱心
    ctx.strokeStyle = 'rgba(245,235,205,.85)';
    ctx.lineWidth = 8;
    star(ctx, 930, 390, 18, 0.2);
    ctx.beginPath();
    ctx.arc(1050, 260, 20, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(100, 430);
    ctx.quadraticCurveTo(190, 380, 280, 430);
    ctx.quadraticCurveTo(370, 480, 460, 430);
    ctx.stroke();
    // 粉笔槽上的小字
    ctx.font = '30px "KaiTi","SimSun",serif';
    ctx.fillStyle = 'rgba(245,235,205,.5)';
    ctx.fillText('—— 致我们的2024', 640, 470);
  });

  /* 电视屏幕 */
  var tvTex = makeTexture(1024, 640, function (ctx, w, h) {
    var bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#101a2d');
    bg.addColorStop(0.55, '#1b2545');
    bg.addColorStop(1, '#090d16');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    // 彩色纸屑
    var colors = ['#ffd166', '#ef476f', '#06d6a0', '#72ddf7', '#f78c6b', '#c77dff'];
    for (var i = 0; i < 130; i++) {
      ctx.fillStyle = colors[i % colors.length];
      ctx.globalAlpha = rr(0.25, 0.85);
      ctx.save();
      ctx.translate(rr(0, w), rr(0, h));
      ctx.rotate(rr(0, Math.PI));
      ctx.fillRect(0, 0, rr(7, 22), rr(3, 9));
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    // 舞台光晕
    var glow = ctx.createRadialGradient(w * 0.5, h * 0.48, 10, w * 0.5, h * 0.48, 430);
    glow.addColorStop(0, 'rgba(255,210,120,.26)');
    glow.addColorStop(1, 'rgba(255,210,120,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ffd36e';
    ctx.font = '900 128px "STKaiti","KaiTi","SimSun",serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('元旦联欢', w / 2, 245);
    ctx.fillStyle = '#f7f2e6';
    ctx.font = 'bold 46px "Microsoft YaHei","SimHei",sans-serif';
    ctx.fillText('2024 · 我们的教室', w / 2, 348);
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.font = '26px "Microsoft YaHei","SimHei",sans-serif';
    ctx.fillText('HAPPY NEW YEAR', w / 2, 405);
    // 播放进度条
    ctx.fillStyle = 'rgba(255,255,255,.18)';
    roundRectPath(ctx, 210, 535, 604, 10, 5); ctx.fill();
    ctx.fillStyle = '#ef476f';
    roundRectPath(ctx, 210, 535, 378, 10, 5); ctx.fill();
    ctx.beginPath();
    ctx.arc(588, 540, 19, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,.88)';
    ctx.fill();
    ctx.fillStyle = '#101a2d';
    ctx.beginPath();
    ctx.moveTo(583, 531); ctx.lineTo(583, 549); ctx.lineTo(598, 540); ctx.closePath();
    ctx.fill();
    // 屏幕内细线
    ctx.strokeStyle = 'rgba(255,255,255,.14)';
    ctx.lineWidth = 3;
    ctx.strokeRect(10, 10, w - 20, h - 20);
  });

  /* 红对联 */
  function makeCoupletTex(kind) {
    return makeTexture(256, 1024, function (ctx, w, h) {
      var grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, '#bd1a14');
      grad.addColorStop(1, '#8f0e0c');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(245,198,74,.9)';
      ctx.lineWidth = 7;
      ctx.strokeRect(12, 12, w - 24, h - 24);
      ctx.fillStyle = '#f6d67a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (kind === 'left') {
        ctx.font = 'bold 72px "Times New Roman",serif';
        ctx.fillText('2024', w / 2, 92);
        vtext(ctx, '欢度元旦', w / 2, 200, 84, '#f8da82', 102, '"KaiTi","STKaiti","SimSun",serif');
      } else {
        vtext(ctx, '马到成功', w / 2, 130, 86, '#f8da82', 110, '"KaiTi","STKaiti","SimSun",serif');
        ctx.font = 'bold 34px "Times New Roman",serif';
        ctx.fillText('Good Luck', w / 2, 900);
      }
    });
  }
  var coupletLeftTex = makeCoupletTex('left');
  var coupletRightTex = makeCoupletTex('right');

  /* 蓝色宣传栏 / 白色班级文化栏 */
  function makeBulletinTex(kind) {
    return makeTexture(1536, 384, function (ctx, w, h) {
      var bg = ctx.createLinearGradient(0, 0, w, h);
      if (kind === 'blue') {
        bg.addColorStop(0, '#54aecd');
        bg.addColorStop(1, '#1c6f9c');
      } else {
        bg.addColorStop(0, '#fff7e6');
        bg.addColorStop(1, '#f2e1bd');
      }
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = kind === 'blue' ? 'rgba(230,247,255,.9)' : 'rgba(189,38,29,.9)';
      ctx.lineWidth = 12;
      ctx.strokeRect(8, 8, w - 16, h - 16);
      // 左侧标题区
      ctx.fillStyle = kind === 'blue' ? 'rgba(255,255,255,.18)' : 'rgba(193,38,29,.08)';
      ctx.fillRect(20, 20, 230, h - 40);
      ctx.save();
      ctx.fillStyle = kind === 'blue' ? '#f7fbff' : '#b3231a';
      ctx.font = 'bold 60px "Microsoft YaHei","SimHei",sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (var q = 0; q < 4; q++) {
        ctx.fillText((kind === 'blue' ? '学习园地' : '班级文化').charAt(q), 135, 78 + q * 70);
      }
      ctx.restore();
      // 纸张和照片
      var colors = kind === 'blue' ? ['#fffdf5', '#fff2d0', '#e6f4ff', '#f8f1dd'] : ['#fffdf7', '#fff0d5', '#f7f0e2', '#ffffff'];
      for (var i = 0; i < 11; i++) {
        var pw = rr(120, 220), ph = rr(110, 190);
        var px = 280 + i * 108 + rr(-20, 20), py = rr(30, h - ph - 20);
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(rr(-0.07, 0.07));
        ctx.fillStyle = colors[i % colors.length];
        ctx.shadowColor = 'rgba(0,0,0,.15)';
        ctx.shadowBlur = 8;
        ctx.shadowOffsetY = 3;
        roundRectPath(ctx, 0, 0, pw, ph, 4); ctx.fill();
        ctx.shadowColor = 'transparent';
        if (i % 4 === 0) {
          // 小照片
          var pg = ctx.createLinearGradient(0, 0, pw, ph);
          pg.addColorStop(0, pick(['#8dc7e8', '#f2c36b', '#b6d48b', '#efb1a9']));
          pg.addColorStop(1, pick(['#e7f1f7', '#ffe4b0', '#d7ebbf', '#f7d7d4']));
          ctx.fillStyle = pg;
          ctx.fillRect(12, 12, pw - 24, ph - 46);
          ctx.fillStyle = 'rgba(255,255,255,.28)';
          ctx.fillRect(30, 28, pw - 70, 10);
          ctx.fillRect(30, 50, pw - 105, 8);
        } else {
          // 纸张上的字
          ctx.fillStyle = kind === 'blue' ? 'rgba(34,47,57,.68)' : 'rgba(46,33,25,.65)';
          ctx.font = 'bold 18px "Microsoft YaHei","SimHei",sans-serif';
          ctx.fillText('通知 / 学习', 16, 42);
          ctx.fillStyle = 'rgba(70,75,80,.36)';
          for (var j = 0; j < 5; j++) {
            ctx.fillRect(18, 64 + j * 18, pw - 42, 6);
          }
        }
        ctx.strokeStyle = 'rgba(0,0,0,.12)';
        ctx.lineWidth = 2;
        ctx.strokeRect(0, 0, pw, ph);
        ctx.restore();
      }
      // 红纸装饰
      ctx.fillStyle = 'rgba(202,39,30,.9)';
      ctx.beginPath();
      ctx.moveTo(540, 26); ctx.lineTo(600, 60); ctx.lineTo(540, 94); ctx.lineTo(480, 60);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,227,150,.9)';
      ctx.font = 'bold 26px "KaiTi","SimSun",serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('福', 540, 60);
      // 底部红条
      ctx.fillStyle = kind === 'blue' ? 'rgba(255,255,255,.22)' : 'rgba(193,38,29,.78)';
      ctx.fillRect(250, h - 52, w - 270, 22);
    });
  }
  var bulletinBlueTex = makeBulletinTex('blue');
  var bulletinWhiteTex = makeBulletinTex('white');

  /* 蓝色帆船海报 */
  var shipTex = makeTexture(512, 1024, function (ctx, w, h) {
    var bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#5aa9e6');
    bg.addColorStop(0.62, '#9ed4f4');
    bg.addColorStop(1, '#d8effb');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    // 太阳
    ctx.fillStyle = 'rgba(255,244,178,.9)';
    ctx.beginPath(); ctx.arc(390, 190, 62, 0, Math.PI * 2); ctx.fill();
    // 海浪
    for (var i = 0; i < 5; i++) {
      ctx.fillStyle = 'rgba(255,255,255,' + (0.12 + i * 0.05) + ')';
      ctx.beginPath();
      ctx.moveTo(0, h * 0.72 + i * 32);
      for (var x = 0; x <= w; x += 20) {
        ctx.lineTo(x, h * 0.72 + i * 32 + Math.sin(x * 0.025 + i) * 18);
      }
      ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath(); ctx.fill();
    }
    // 帆船
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(120, 690); ctx.lineTo(390, 690); ctx.lineTo(345, 760); ctx.lineTo(165, 760); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e8eef2';
    ctx.fillRect(250, 360, 8, 330);
    ctx.beginPath();
    ctx.moveTo(260, 370); ctx.lineTo(360, 620); ctx.lineTo(260, 620); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(242, 420); ctx.lineTo(150, 620); ctx.lineTo(242, 620); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#214b70';
    ctx.fillRect(80, 760, 350, 18);
    ctx.fillStyle = '#f8fbff';
    ctx.font = 'bold 70px "KaiTi","SimSun",serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('青春扬帆', w / 2, 92);
    ctx.font = 'bold 48px "KaiTi","SimSun",serif';
    ctx.fillText('逐梦远航', w / 2, 912);
    ctx.fillStyle = 'rgba(255,255,255,.6)';
    ctx.font = '24px "Microsoft YaHei",sans-serif';
    ctx.fillText('2024 · 一起出发', w / 2, 668);
  });

  /* 绿色学习园地 */
  var greenTex = makeTexture(512, 1024, function (ctx, w, h) {
    var bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#2c6b48');
    bg.addColorStop(1, '#194a33');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(235,222,172,.85)';
    ctx.lineWidth = 8;
    ctx.strokeRect(14, 14, w - 28, h - 28);
    ctx.fillStyle = '#f5e5a6';
    ctx.font = 'bold 64px "KaiTi","SimSun",serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('学习园地', w / 2, 92);
    // 表格
    ctx.fillStyle = 'rgba(255,255,255,.86)';
    ctx.fillRect(58, 150, w - 116, 760);
    ctx.strokeStyle = 'rgba(44,70,60,.28)';
    ctx.lineWidth = 3;
    for (var r = 0; r < 8; r++) {
      var y = 150 + r * 95;
      ctx.beginPath(); ctx.moveTo(58, y); ctx.lineTo(w - 58, y); ctx.stroke();
    }
    for (var c = 0; c < 3; c++) {
      var x = 58 + c * (w - 116) / 2;
      ctx.beginPath(); ctx.moveTo(x, 150); ctx.lineTo(x, 910); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(40,55,48,.82)';
    ctx.font = '30px "KaiTi","SimSun",serif';
    for (var rr2 = 0; rr2 < 8; rr2++) {
      for (var cc = 0; cc < 2; cc++) {
        ctx.fillText(pick(['语文', '数学', '英语', '物理', '化学', '生物', '历史', '地理', '自习', '班会', '劳动', '体育']), 58 + (cc + 0.5) * (w - 116) / 2, 150 + rr2 * 95 + 34);
      }
    }
    ctx.fillStyle = 'rgba(255,255,255,.62)';
    ctx.font = '26px "Microsoft YaHei",sans-serif';
    ctx.fillText('每天进步一点点', w / 2, 972);
  });

  /* 红色宣传海报 */
  var redPosterTex = makeTexture(512, 1024, function (ctx, w, h) {
    var bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#cf2a22');
    bg.addColorStop(1, '#8e0f0e');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(247,208,100,.9)';
    ctx.lineWidth = 9;
    ctx.strokeRect(16, 16, w - 32, h - 32);
    ctx.fillStyle = '#ffe18a';
    ctx.font = 'bold 90px "STKaiti","KaiTi","SimSun",serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (var i = 0; i < 4; i++) ctx.fillText('班级风采'.charAt(i), w / 2, 150 + i * 108);
    ctx.fillStyle = 'rgba(255,245,220,.9)';
    ctx.fillRect(86, 640, w - 172, 7);
    ctx.font = 'bold 54px "Microsoft YaHei","SimHei",sans-serif';
    ctx.fillText('2024', w / 2, 760);
    ctx.font = '34px "KaiTi","SimSun",serif';
    ctx.fillText('一起向未来', w / 2, 850);
    ctx.fillStyle = 'rgba(255,221,140,.55)';
    ctx.font = '26px "Microsoft YaHei",sans-serif';
    ctx.fillText('新年 · 新起点', w / 2, 925);
  });

  /* 时钟 */
  var clockTex = makeTexture(512, 512, function (ctx, w, h) {
    ctx.fillStyle = '#fffdf7';
    ctx.beginPath(); ctx.arc(w / 2, h / 2, w / 2 - 6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#1b1f26';
    ctx.lineWidth = 16;
    ctx.beginPath(); ctx.arc(w / 2, h / 2, w / 2 - 16, 0, Math.PI * 2); ctx.stroke();
    ctx.save();
    ctx.translate(w / 2, h / 2);
    for (var i = 0; i < 60; i++) {
      var a = i * Math.PI / 30;
      var r1 = i % 5 === 0 ? 176 : 190;
      ctx.strokeStyle = i % 5 === 0 ? '#1e2229' : 'rgba(40,44,50,.55)';
      ctx.lineWidth = i % 5 === 0 ? 7 : 3;
      ctx.beginPath();
      ctx.moveTo(Math.sin(a) * r1, -Math.cos(a) * r1);
      ctx.lineTo(Math.sin(a) * 214, -Math.cos(a) * 214);
      ctx.stroke();
    }
    ctx.fillStyle = '#1b1f26';
    ctx.font = 'bold 56px "Microsoft YaHei",sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (var n = 1; n <= 12; n++) {
      var na = n * Math.PI / 6;
      ctx.fillText(String(n), Math.sin(na) * 150, -Math.cos(na) * 150);
    }
    // 10:10
    function hand(angle, length, width, color) {
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.sin(angle) * length, -Math.cos(angle) * length); ctx.stroke();
    }
    hand((10 + 10 / 60) * Math.PI / 6, 112, 16, '#1b1f26');
    hand(10 * Math.PI / 6, 170, 10, '#1b1f26');
    hand(38 * Math.PI / 30, 192, 4, '#c82019');
    ctx.fillStyle = '#c82019';
    ctx.beginPath(); ctx.arc(0, 0, 14, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  });

  /* 蓝色窗帘 */
  var curtainTex = makeTexture(256, 512, function (ctx, w, h) {
    ctx.fillStyle = '#b9d9ea';
    ctx.fillRect(0, 0, w, h);
    for (var x = 0; x < w; x += 2) {
      var s = 0.5 + 0.5 * Math.sin(x * 0.072);
      ctx.fillStyle = 'rgba(255,255,255,' + (0.04 + s * 0.13) + ')';
      ctx.fillRect(x, 0, 2, h);
    }
    var top = ctx.createLinearGradient(0, 0, 0, 60);
    top.addColorStop(0, 'rgba(255,255,255,.35)');
    top.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = top;
    ctx.fillRect(0, 0, w, 60);
    ctx.fillStyle = 'rgba(86,142,178,.28)';
    ctx.fillRect(0, 0, w, 14);
    ctx.fillRect(0, h - 22, w, 22);
    ctx.fillStyle = 'rgba(255,255,255,.4)';
    ctx.fillRect(0, h - 34, w, 5);
  });

  /* 安全出口 */
  var exitTex = makeTexture(512, 256, function (ctx, w, h) {
    ctx.fillStyle = '#08743c';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,.85)';
    ctx.lineWidth = 8;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.fillStyle = '#f7fff8';
    ctx.font = 'bold 82px "Microsoft YaHei","SimHei",sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('安全出口', w / 2 + 46, h / 2);
    ctx.beginPath();
    ctx.moveTo(38, h / 2); ctx.lineTo(110, h / 2 - 48);
    ctx.lineTo(110, h / 2 - 18); ctx.lineTo(180, h / 2 - 18);
    ctx.lineTo(180, h / 2 + 18); ctx.lineTo(110, h / 2 + 18);
    ctx.lineTo(110, h / 2 + 48); ctx.closePath(); ctx.fill();
  });

  /* 福字菱形 */
  var fuTex = makeTexture(256, 256, function (ctx, w, h) {
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#c51f17';
    ctx.fillRect(-88, -88, 176, 176);
    ctx.strokeStyle = '#f3c95c';
    ctx.lineWidth = 9;
    ctx.strokeRect(-79, -79, 158, 158);
    ctx.restore();
    ctx.fillStyle = '#f8d86a';
    ctx.font = 'bold 122px "KaiTi","STKaiti","SimSun",serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('福', w / 2, h / 2 + 4);
  });

  /* 木纹 */
  var woodTex = makeTexture(512, 512, function (ctx, w, h) {
    ctx.fillStyle = '#cfc2a9';
    ctx.fillRect(0, 0, w, h);
    for (var i = 0; i < 70; i++) {
      ctx.strokeStyle = 'rgba(' + (128 + Math.floor(rr(-18, 18))) + ',' + (108 + Math.floor(rr(-14, 14))) + ',84,' + rr(0.05, 0.16) + ')';
      ctx.lineWidth = rr(1, 3.5);
      ctx.beginPath();
      var yy = rr(0, h);
      ctx.moveTo(0, yy);
      for (var x = 0; x <= w; x += 32) {
        ctx.lineTo(x, yy + Math.sin(x * 0.018 + i) * rr(0, 8));
      }
      ctx.stroke();
    }
    for (var k = 0; k < 5; k++) {
      var kx = rr(0, w), ky = rr(0, h);
      ctx.strokeStyle = 'rgba(112,94,72,.12)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(kx, ky, rr(10, 30), rr(4, 12), rr(0, 3), 0, Math.PI * 2); ctx.stroke();
    }
  }, true);

  /* 讲台红布 */
  var clothTex = makeTexture(1024, 256, function (ctx, w, h) {
    var bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#cf2b21');
    bg.addColorStop(1, '#981310');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(247,206,96,.9)';
    ctx.lineWidth = 7;
    ctx.strokeRect(12, 12, w - 24, h - 24);
    ctx.fillStyle = '#ffe18b';
    ctx.font = '900 112px "KaiTi","STKaiti","SimSun",serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('2024 元旦联欢', w / 2, h / 2 + 6);
  });

  /* ---------- 材质 ---------- */
  var mats = {
    wall: new THREE.MeshStandardMaterial({ color: 0xf0ece1, roughness: 0.94 }),
    floor: new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.82, metalness: 0.01 }),
    ceiling: new THREE.MeshStandardMaterial({ map: ceilTex, roughness: 0.98 }),
    wood: new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.78 }),
    woodDark: new THREE.MeshStandardMaterial({ color: 0x4e3624, roughness: 0.8 }),
    baseboard: new THREE.MeshStandardMaterial({ color: 0x6f7470, roughness: 0.86 }),
    white: new THREE.MeshStandardMaterial({ color: 0xf7f6f1, roughness: 0.75 }),
    cream: new THREE.MeshStandardMaterial({ color: 0xe9e2d0, roughness: 0.85 }),
    black: new THREE.MeshStandardMaterial({ color: 0x17191d, roughness: 0.58 }),
    blackMatte: new THREE.MeshStandardMaterial({ color: 0x202329, roughness: 0.92 }),
    blue: new THREE.MeshStandardMaterial({ color: 0x1b52a3, roughness: 0.44, metalness: 0.28 }),
    blueDark: new THREE.MeshStandardMaterial({ color: 0x173e79, roughness: 0.5, metalness: 0.25 }),
    silver: new THREE.MeshStandardMaterial({ color: 0xc8cdd0, roughness: 0.35, metalness: 0.75 }),
    red: new THREE.MeshStandardMaterial({ color: 0xc2261c, roughness: 0.72 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xe0b24a, roughness: 0.42, metalness: 0.55 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x9fc4d8, transparent: true, opacity: 0.16, roughness: 0.06, metalness: 0.05, depthWrite: false, side: THREE.DoubleSide }),
    curtain: new THREE.MeshStandardMaterial({ map: curtainTex, roughness: 0.95, side: THREE.DoubleSide }),
    boardFrame: new THREE.MeshStandardMaterial({ color: 0x2a3d42, roughness: 0.55, metalness: 0.35 }),
    frame: new THREE.MeshStandardMaterial({ color: 0xe8e9e5, roughness: 0.5, metalness: 0.25 }),
    orange: new THREE.MeshStandardMaterial({ color: 0xf08a1d, roughness: 0.78 }),
    leaf: new THREE.MeshStandardMaterial({ color: 0x4e8d3f, roughness: 0.9 }),
    banana: new THREE.MeshStandardMaterial({ color: 0xf2ca40, roughness: 0.72 }),
    bottle: new THREE.MeshStandardMaterial({ color: 0x8fcbe8, transparent: true, opacity: 0.58, roughness: 0.18, metalness: 0.05, depthWrite: false }),
    bottleCap: new THREE.MeshStandardMaterial({ color: 0xf8f8f5, roughness: 0.6 }),
    screen: new THREE.MeshBasicMaterial({ map: tvTex, toneMapped: false }),
    clock: new THREE.MeshBasicMaterial({ map: clockTex, toneMapped: false }),
    slogan: new THREE.MeshBasicMaterial({ map: sloganTex, transparent: true, depthWrite: false, toneMapped: false }),
    fu: new THREE.MeshBasicMaterial({ map: fuTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }),
    chalk: new THREE.MeshStandardMaterial({ map: chalkTex, roughness: 0.96 }),
    outside: new THREE.MeshBasicMaterial({ map: outsideTex }),
    led: new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
    exit: new THREE.MeshBasicMaterial({ map: exitTex, toneMapped: false }),
    cloth: new THREE.MeshStandardMaterial({ map: clothTex, roughness: 0.85 }),
    ledFrame: new THREE.MeshStandardMaterial({ color: 0xdedbd1, roughness: 0.7 }),
    bag: new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.94 }),
    bagRed: new THREE.MeshStandardMaterial({ color: 0x8d2c2a, roughness: 0.94 }),
    bagBlue: new THREE.MeshStandardMaterial({ color: 0x314f7e, roughness: 0.94 })
  };

  var bookColors = [0x2f507d, 0x8d3d33, 0x497150, 0xc48a3a, 0x5f4e7d, 0xd7d0be, 0x3c6b74, 0xa44d58, 0x2f6a4b];
  var bookMats = bookColors.map(function (c) { return new THREE.MeshStandardMaterial({ color: c, roughness: 0.82 }); });
  var snackColors = [0xf0c84a, 0x70c6e6, 0xcf5c9f, 0xf08e38, 0x7ec85a, 0x9a6bd6];
  var snackMats = snackColors.map(function (c) { return new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 }); });

  /* ---------- 几何小工具 ---------- */
  var geoCache = new Map();
  function boxGeo(w, h, d) {
    var key = w + '|' + h + '|' + d;
    if (!geoCache.has(key)) geoCache.set(key, new THREE.BoxGeometry(w, h, d));
    return geoCache.get(key);
  }
  function addBox(w, h, d, mat, x, y, z, opt) {
    opt = opt || {};
    var m = new THREE.Mesh(boxGeo(w, h, d), mat);
    m.position.set(x, y, z);
    if (opt.ry) m.rotation.y = opt.ry;
    if (opt.rx) m.rotation.x = opt.rx;
    if (opt.rz) m.rotation.z = opt.rz;
    m.castShadow = opt.cast !== undefined ? opt.cast : true;
    m.receiveShadow = opt.receive !== undefined ? opt.receive : true;
    (opt.parent || scene).add(m);
    return m;
  }
  function addPlane(w, h, mat, x, y, z, opt) {
    opt = opt || {};
    var m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(x, y, z);
    if (opt.rx) m.rotation.x = opt.rx;
    if (opt.ry) m.rotation.y = opt.ry;
    if (opt.rz) m.rotation.z = opt.rz;
    m.castShadow = opt.cast !== undefined ? opt.cast : false;
    m.receiveShadow = opt.receive !== undefined ? opt.receive : true;
    (opt.parent || scene).add(m);
    return m;
  }
  function addCyl(rt, rb, h, mat, x, y, z, opt) {
    opt = opt || {};
    var m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, opt.seg || 16), mat);
    m.position.set(x, y, z);
    if (opt.ry) m.rotation.y = opt.ry;
    if (opt.rx) m.rotation.x = opt.rx;
    if (opt.rz) m.rotation.z = opt.rz;
    m.castShadow = opt.cast !== undefined ? opt.cast : true;
    m.receiveShadow = opt.receive !== undefined ? opt.receive : true;
    (opt.parent || scene).add(m);
    return m;
  }

  /* ---------- 房间外壳 ---------- */
  addPlane(ROOM.w, ROOM.d, mats.floor, 0, 0, 0, { rx: -Math.PI / 2, receive: true });
  addPlane(ROOM.w, ROOM.d, mats.ceiling, 0, ROOM.h, 0, { rx: Math.PI / 2, receive: false });
  // 前后墙
  addBox(ROOM.w + 0.2, ROOM.h, 0.2, mats.wall, 0, ROOM.h / 2, FRONT - 0.1, { cast: false });
  addBox(ROOM.w + 0.2, ROOM.h, 0.2, mats.wall, 0, ROOM.h / 2, BACK + 0.1, { cast: false });

  var walkBoxes = [];

  function makeWindow(side, z0, z1) {
    var x = side * 4.9;
    var y0 = 1.15, y1 = 2.45, cy = (y0 + y1) / 2, h = y1 - y0;
    var w = z1 - z0, cz = (z0 + z1) / 2;
    // 玻璃
    addPlane(w, h, mats.glass, x + side * 0.015, cy, cz, { ry: side < 0 ? Math.PI / 2 : -Math.PI / 2, receive: false });
    // 框
    var fx = side * 4.84;
    addBox(0.07, h + 0.14, 0.08, mats.frame, fx, cy, z0 + 0.04, { cast: false });
    addBox(0.07, h + 0.14, 0.08, mats.frame, fx, cy, z1 - 0.04, { cast: false });
    addBox(0.07, h + 0.14, 0.06, mats.frame, fx, cy, cz, { cast: false });
    addBox(0.07, 0.08, w + 0.08, mats.frame, fx, y1 + 0.02, cz, { cast: false });
    addBox(0.07, 0.08, w + 0.08, mats.frame, fx, y0 - 0.02, cz, { cast: false });
    // 窗台
    addBox(0.2, 0.045, w + 0.22, mats.frame, side * 4.72, y0 - 0.035, cz, { cast: false });
    // 窗帘杆
    var rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, w + 0.3, 10), mats.frame);
    rod.rotation.x = Math.PI / 2;
    rod.position.set(side * 4.7, 2.52, cz);
    rod.castShadow = false;
    scene.add(rod);
    // 窗帘
    makeCurtainPanel(side, z0 + 0.36, 0.62, h + 0.14, 1.80, 0.0);
    makeCurtainPanel(side, z1 - 0.36, 0.62, h + 0.14, 1.80, 1.3);
    // 红灯笼串
    for (var i = 0; i < 3; i++) addLantern(side * 4.68, 2.35, z0 + 0.5 + i * 0.58, side < 0 ? Math.PI / 2 : -Math.PI / 2, 0.85);
  }

  function makeCurtainPanel(side, zCenter, width, height, yCenter, phase) {
    var g = new THREE.PlaneGeometry(width, height, 18, 1);
    var pos = g.attributes.position;
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      pos.setZ(i, Math.sin(x * 24 + phase) * 0.035);
    }
    g.computeVertexNormals();
    var m = new THREE.Mesh(g, mats.curtain);
    m.position.set(side * 4.72, yCenter, zCenter);
    m.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2;
    m.castShadow = false;
    m.receiveShadow = true;
    scene.add(m);
  }

  function addLantern(x, y, z, rotY, scale) {
    var g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = rotY || 0;
    g.scale.setScalar(scale || 1);
    var string = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.16, 6), mats.red);
    string.position.y = 0.10;
    g.add(string);
    var body = new THREE.Mesh(new THREE.SphereGeometry(0.085, 14, 10), mats.red);
    body.scale.set(1, 0.88, 1);
    g.add(body);
    var capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.025, 10), mats.gold);
    capTop.position.y = 0.085;
    g.add(capTop);
    var capBottom = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.024, 10), mats.gold);
    capBottom.position.y = -0.085;
    g.add(capBottom);
    var tassel = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.006, 0.18, 6), mats.red);
    tassel.position.y = -0.20;
    g.add(tassel);
    scene.add(g);
  }

  function buildSideWall(side, openings) {
    var x = side * 4.9;
    var y0 = 1.15, y1 = 2.45;
    function wallBox(yA, yB, zA, zB) {
      if (zB - zA < 0.001) return;
      addBox(0.2, yB - yA, zB - zA, mats.wall, x, (yA + yB) / 2, (zA + zB) / 2, { cast: false });
    }
    wallBox(0, y0, FRONT, BACK);
    wallBox(y1, ROOM.h, FRONT, BACK);
    var sorted = openings.slice().sort(function (a, b) { return a.z0 - b.z0; });
    var prev = FRONT;
    for (var i = 0; i < sorted.length; i++) {
      if (sorted[i].z0 > prev) wallBox(y0, y1, prev, sorted[i].z0);
      prev = sorted[i].z1;
    }
    if (prev < BACK) wallBox(y0, y1, prev, BACK);
    for (var j = 0; j < sorted.length; j++) makeWindow(side, sorted[j].z0, sorted[j].z1);
  }

  buildSideWall(-1, [{ z0: -2.7, z1: -0.7 }, { z0: 0.3, z1: 2.3 }]);
  buildSideWall(1, [{ z0: -2.3, z1: -0.3 }, { z0: 0.5, z1: 2.5 }]);

  // 踢脚线
  addBox(ROOM.w, 0.12, 0.035, mats.baseboard, 0, 0.06, BACK - 0.018, { cast: false });
  addBox(ROOM.w, 0.12, 0.035, mats.baseboard, 0, 0.06, FRONT + 0.018, { cast: false });
  addBox(0.035, 0.12, ROOM.d, mats.baseboard, LEFT + 0.018, 0.06, 0, { cast: false });
  addBox(0.035, 0.12, ROOM.d, mats.baseboard, RIGHT - 0.018, 0.06, 0, { cast: false });

  // 窗外背景
  addPlane(18, 10, mats.outside, -7.2, 5, 0, { ry: Math.PI / 2, receive: false });
  addPlane(18, 10, mats.outside, 7.2, 5, 0, { ry: -Math.PI / 2, receive: false });

  /* ---------- 后墙班级文化板 ---------- */
  for (var pi = 0; pi < 5; pi++) {
    var pm = new THREE.MeshStandardMaterial({ map: makePanelTexture(pi), roughness: 0.88 });
    var panel = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.5), pm);
    panel.position.set(-2.9 + pi * 1.45, 1.68, BACK - 0.02);
    panel.rotation.y = Math.PI;
    panel.receiveShadow = true;
    scene.add(panel);
  }
  // 后墙左侧蓝色帆船海报
  addPlane(0.58, 1.25, new THREE.MeshStandardMaterial({ map: shipTex, roughness: 0.85 }), -4.2, 1.65, BACK - 0.022, { ry: Math.PI });

  // 后墙红色彩带
  (function () {
    var pts = [];
    for (var i = 0; i <= 48; i++) {
      var t = i / 48;
      pts.push(new THREE.Vector3(-4.5 + 9 * t, 2.46 + Math.sin(t * Math.PI * 8) * 0.045, BACK - 0.10));
    }
    var curve = new THREE.CatmullRomCurve3(pts);
    var tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 80, 0.028, 6, false), mats.red);
    tube.castShadow = false;
    scene.add(tube);
    // 彩带下方挂福字和流苏
    for (var k = 0; k < 9; k++) {
      var ox = -3.7 + k * 0.92;
      var g = new THREE.Group();
      g.position.set(ox, 2.36, BACK - 0.09);
      var s = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.15, 5), mats.red);
      s.position.y = 0.04; g.add(s);
      var fu = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.17), mats.fu);
      fu.position.y = -0.08; fu.rotation.y = Math.PI; g.add(fu);
      var tas = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.006, 0.16, 5), mats.red);
      tas.position.y = -0.24; g.add(tas);
      scene.add(g);
    }
  })();

  /* ---------- 前墙：黑板、电视、标语、对联、钟、门 ---------- */
  // 黑板
  addPlane(3.1, 1.15, mats.chalk, -2.45, 1.62, FRONT + 0.015);
  addBox(0.055, 1.24, 0.05, mats.boardFrame, -4.02, 1.62, FRONT + 0.04, { cast: false });
  addBox(0.055, 1.24, 0.05, mats.boardFrame, -0.88, 1.62, FRONT + 0.04, { cast: false });
  addBox(3.2, 0.055, 0.05, mats.boardFrame, -2.45, 2.25, FRONT + 0.04, { cast: false });
  addBox(3.2, 0.055, 0.05, mats.boardFrame, -2.45, 0.99, FRONT + 0.04, { cast: false });
  addBox(3.22, 0.035, 0.12, mats.boardFrame, -2.45, 0.955, FRONT + 0.08, { cast: false });
  // 粉笔
  addCyl(0.012, 0.012, 0.075, new THREE.MeshStandardMaterial({ color: 0xf7f5ea }), -3.5, 0.98, FRONT + 0.09, { rz: Math.PI / 2, seg: 8, cast: false });
  addCyl(0.012, 0.012, 0.07, new THREE.MeshStandardMaterial({ color: 0xf1d36b }), -3.25, 0.98, FRONT + 0.09, { rz: Math.PI / 2, seg: 8, cast: false });
  addCyl(0.012, 0.012, 0.065, new THREE.MeshStandardMaterial({ color: 0xe8a4a4 }), -3.05, 0.98, FRONT + 0.09, { rz: Math.PI / 2, seg: 8, cast: false });

  // 电视
  addBox(1.92, 1.14, 0.09, mats.black, 0.1, 1.59, FRONT + 0.075);
  addPlane(1.72, 1.00, mats.screen, 0.1, 1.59, FRONT + 0.125);
  addBox(0.06, 0.35, 0.04, mats.black, -0.62, 1.35, FRONT + 0.13, { cast: false });
  addBox(0.06, 0.35, 0.04, mats.black, 0.82, 1.35, FRONT + 0.13, { cast: false });

  // 红字标语
  addPlane(4.0, 0.78, mats.slogan, -1.1, 2.59, FRONT + 0.022);

  // 对联和红海报
  var leftCoupletMat = new THREE.MeshStandardMaterial({ map: coupletLeftTex, roughness: 0.88 });
  var rightCoupletMat = new THREE.MeshStandardMaterial({ map: coupletRightTex, roughness: 0.88 });
  addPlane(0.26, 1.3, leftCoupletMat, -4.25, 1.7, FRONT + 0.02);
  addPlane(0.22, 1.3, rightCoupletMat, 1.18, 1.7, FRONT + 0.02);
  addPlane(0.34, 1.42, rightCoupletMat, 1.55, 1.66, FRONT + 0.021);
  var redPosterMat = new THREE.MeshStandardMaterial({ map: redPosterTex, roughness: 0.88 });
  addPlane(0.58, 1.16, redPosterMat, 2.18, 1.58, FRONT + 0.02);

  // 时钟
  var clockFace = new THREE.Mesh(new THREE.CircleGeometry(0.22, 48), mats.clock);
  clockFace.position.set(2.86, 2.55, FRONT + 0.035);
  scene.add(clockFace);
  var clockRim = new THREE.Mesh(new THREE.TorusGeometry(0.222, 0.018, 8, 48), mats.black);
  clockRim.position.set(2.86, 2.55, FRONT + 0.04);
  scene.add(clockRim);

  // 安全出口门
  addBox(0.88, 2.05, 0.06, mats.woodDark, 4.14, 1.025, FRONT + 0.03);
  addBox(0.98, 0.10, 0.10, mats.woodDark, 4.14, 2.08, FRONT + 0.045, { cast: false });
  addBox(0.10, 2.16, 0.10, mats.woodDark, 3.65, 1.06, FRONT + 0.045, { cast: false });
  addBox(0.10, 2.16, 0.10, mats.woodDark, 4.63, 1.06, FRONT + 0.045, { cast: false });
  addBox(0.30, 0.38, 0.03, mats.glass, 4.14, 1.55, FRONT + 0.066, { cast: false });
  addBox(0.10, 0.035, 0.035, mats.silver, 3.80, 1.0, FRONT + 0.075, { cast: false });
  addPlane(0.44, 0.21, mats.exit, 4.14, 2.25, FRONT + 0.05);
  // 门边开关
  addBox(0.08, 0.12, 0.02, mats.white, 3.52, 1.35, FRONT + 0.05, { cast: false });

  /* ---------- 侧墙公告栏、海报、窗帘 ---------- */
  addPlane(3.4, 0.62, new THREE.MeshStandardMaterial({ map: bulletinBlueTex, roughness: 0.88 }), LEFT + 0.02, 0.80, 0.35, { ry: Math.PI / 2 });
  addPlane(3.25, 0.64, new THREE.MeshStandardMaterial({ map: bulletinWhiteTex, roughness: 0.88 }), RIGHT - 0.02, 0.79, 0.9, { ry: -Math.PI / 2 });
  addPlane(0.72, 1.5, new THREE.MeshStandardMaterial({ map: greenTex, roughness: 0.88 }), LEFT + 0.02, 1.72, -3.2, { ry: Math.PI / 2 });
  addPlane(0.72, 1.42, redPosterMat, RIGHT - 0.02, 1.68, -3.15, { ry: -Math.PI / 2 });

  /* ---------- 空调和音箱 ---------- */
  function makeAC(x, y, z, ry, scale) {
    var g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = ry || 0;
    g.scale.setScalar(scale || 1);
    var body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.28, 0.2), mats.white);
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);
    for (var i = 0; i < 5; i++) {
      var slat = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.018, 0.01), mats.blackMatte);
      slat.position.set(0, 0.065 - i * 0.035, 0.11);
      slat.castShadow = false;
      g.add(slat);
    }
    var logo = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.035, 0.01), mats.gold);
    logo.position.set(0.31, 0.09, 0.11);
    g.add(logo);
    scene.add(g);
  }
  makeAC(-3.8, 2.66, FRONT + 0.17, 0, 1);
  makeAC(3.62, 2.66, FRONT + 0.17, 0, 1);
  makeAC(3.7, 2.64, BACK - 0.16, Math.PI, 1);

  function makeSpeaker(x, y, z) {
    var g = new THREE.Group();
    g.position.set(x, y, z);
    var box = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.34, 0.16), mats.blackMatte);
    box.castShadow = true;
    g.add(box);
    var cone = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.025, 18), mats.black);
    cone.rotation.x = Math.PI / 2;
    cone.position.z = 0.09;
    g.add(cone);
    scene.add(g);
  }
  makeSpeaker(-4.42, 2.82, FRONT + 0.12);
  makeSpeaker(4.42, 2.82, FRONT + 0.12);

  /* ---------- 门旁饮水机 ---------- */
  (function () {
    var g = new THREE.Group();
    g.position.set(4.25, 0, -2.55);
    var base = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.82, 0.32), mats.white);
    base.position.y = 0.41; base.castShadow = true; base.receiveShadow = true; g.add(base);
    var top = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.06, 0.34), mats.blackMatte);
    top.position.y = 0.85; g.add(top);
    var bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.42, 18), mats.bottle);
    bottle.position.y = 1.10; bottle.castShadow = false; g.add(bottle);
    var neck = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.08, 12), mats.bottle);
    neck.position.y = 0.86; g.add(neck);
    var tap = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.08), mats.silver);
    tap.position.set(0, 0.78, 0.18); g.add(tap);
    scene.add(g);
    walkBoxes.push({ x0: 4.0, x1: 4.5, z0: -2.8, z1: -2.3 });
  })();

  /* ---------- 讲台 ---------- */
  (function () {
    var cx = 0, cz = -3.2;
    addBox(1.55, 0.68, 0.62, mats.wood, cx, 0.34, cz);
    addBox(1.66, 0.055, 0.72, mats.wood, cx, 0.72, cz);
    // 讲台正面红布
    addPlane(1.42, 0.34, mats.cloth, cx, 0.36, cz + 0.322);
    // 电脑
    addBox(0.60, 0.38, 0.045, mats.black, -0.18, 1.0, cz - 0.1);
    addPlane(0.52, 0.30, mats.screen, -0.18, 1.0, cz - 0.075);
    addBox(0.08, 0.16, 0.06, mats.blackMatte, -0.18, 0.82, cz - 0.13, { cast: false });
    addBox(0.46, 0.02, 0.16, mats.blackMatte, -0.18, 0.77, cz + 0.16, { cast: false });
    // 桌上的纸和杯子
    addBox(0.30, 0.02, 0.22, mats.white, 0.44, 0.765, cz + 0.04, { cast: false, ry: 0.12 });
    addCyl(0.035, 0.03, 0.11, mats.red, 0.5, 0.81, cz - 0.14, { seg: 12 });
    // 小话筒
    addCyl(0.012, 0.012, 0.24, mats.blackMatte, 0.0, 0.86, cz - 0.2, { rx: 0.2, seg: 8 });
    walkBoxes.push({ x0: -0.98, x1: 0.98, z0: -3.62, z1: -2.85 });
  })();

  /* ---------- 课桌和椅子 ---------- */
  function makeChair(x, z, rot) {
    var g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rot || 0;
    var seat = new THREE.Mesh(boxGeo(0.42, 0.045, 0.40), mats.wood);
    seat.position.y = 0.45; seat.castShadow = true; seat.receiveShadow = true; g.add(seat);
    var back = new THREE.Mesh(boxGeo(0.42, 0.32, 0.035), mats.wood);
    back.position.set(0, 0.66, 0.205); back.castShadow = true; back.receiveShadow = true; g.add(back);
    // 腿
    for (var lx = -1; lx <= 1; lx += 2) {
      for (var lz = -1; lz <= 1; lz += 2) {
        var leg = new THREE.Mesh(boxGeo(0.035, 0.43, 0.035), mats.blue);
        leg.position.set(lx * 0.18, 0.215, lz * 0.155);
        leg.castShadow = true; g.add(leg);
      }
    }
    // 椅背支架
    var rail = new THREE.Mesh(boxGeo(0.38, 0.03, 0.03), mats.blue);
    rail.position.set(0, 0.78, 0.21); g.add(rail);
    scene.add(g);
    return g;
  }

  function addBookStack(group, bx, bz, count) {
    var y = 0.7865;
    for (var i = 0; i < count; i++) {
      var book = new THREE.Mesh(boxGeo(0.23, 0.028, 0.31), bookMats[Math.floor(rnd() * bookMats.length)]);
      book.position.set(bx + rr(-0.012, 0.012), y + i * 0.028, bz + rr(-0.012, 0.012));
      book.rotation.y = rr(-0.18, 0.18);
      book.castShadow = false;
      group.add(book);
    }
  }
  function addWaterBottle(group, bx, bz) {
    var g = new THREE.Group();
    g.position.set(bx, 0.7625, bz);
    var body = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.034, 0.19, 14), mats.bottle);
    body.position.y = 0.105; body.castShadow = false; g.add(body);
    var cap = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.03, 12), mats.bottleCap);
    cap.position.y = 0.22; g.add(cap);
    var label = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.035, 0.055, 14), snackMats[1]);
    label.position.y = 0.12; label.castShadow = false; g.add(label);
    group.add(g);
  }
  function addTangerine(group, bx, bz) {
    var g = new THREE.Group();
    g.position.set(bx, 0.770, bz);
    for (var i = 0; i < 3; i++) {
      var fruit = new THREE.Mesh(new THREE.SphereGeometry(0.034, 12, 9), mats.orange);
      fruit.position.set(rr(-0.10, 0.10), 0.033, rr(-0.08, 0.08));
      fruit.scale.y = 0.9;
      fruit.castShadow = false;
      g.add(fruit);
      var leaf = new THREE.Mesh(new THREE.SphereGeometry(0.019, 8, 5), mats.leaf);
      leaf.scale.set(1.5, 0.28, 0.6);
      leaf.position.set(fruit.position.x + 0.02, 0.066, fruit.position.z);
      leaf.rotation.y = rr(0, 3);
      leaf.castShadow = false;
      g.add(leaf);
    }
    group.add(g);
  }
  function addBanana(group, bx, bz) {
    var curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.13, 0, 0),
      new THREE.Vector3(-0.05, 0.035, 0.02),
      new THREE.Vector3(0.04, 0.035, 0.02),
      new THREE.Vector3(0.13, 0, 0)
    ]);
    var m = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.019, 6, false), mats.banana);
    m.position.set(bx, 0.792, bz);
    m.rotation.y = rr(-0.8, 0.8);
    m.castShadow = false;
    group.add(m);
  }
  function addSnack(group, bx, bz) {
    var packet = new THREE.Mesh(boxGeo(0.16, 0.022, 0.22), snackMats[Math.floor(rnd() * snackMats.length)]);
    packet.position.set(bx, 0.7835, bz);
    packet.rotation.y = rr(-0.5, 0.5);
    packet.castShadow = false;
    group.add(packet);
  }
  function makeBackpack(x, z, mat) {
    var g = new THREE.Group();
    g.position.set(x, 0.47, z);
    var body = new THREE.Mesh(boxGeo(0.27, 0.36, 0.14), mat);
    body.position.y = 0.18; body.castShadow = true; body.receiveShadow = true; g.add(body);
    var pocket = new THREE.Mesh(boxGeo(0.21, 0.16, 0.05), mat);
    pocket.position.set(0, 0.14, 0.09); g.add(pocket);
    var flap = new THREE.Mesh(boxGeo(0.25, 0.10, 0.16), mat);
    flap.position.set(0, 0.35, 0); g.add(flap);
    var strap = new THREE.Mesh(boxGeo(0.03, 0.32, 0.03), mats.blackMatte);
    strap.position.set(-0.11, 0.22, 0.07); g.add(strap);
    var strap2 = strap.clone(); strap2.position.x = 0.11; g.add(strap2);
    scene.add(g);
  }

  function makeDeskGroup(x, z) {
    var g = new THREE.Group();
    g.position.set(x, 0, z);
    // 桌面
    var top = new THREE.Mesh(boxGeo(1.2, 0.045, 0.55), mats.wood);
    top.position.y = 0.75; top.castShadow = true; top.receiveShadow = true; g.add(top);
    // 桌腿
    for (var lx = -1; lx <= 1; lx += 2) {
      for (var lz = -1; lz <= 1; lz += 2) {
        var leg = new THREE.Mesh(boxGeo(0.048, 0.72, 0.048), mats.blue);
        leg.position.set(lx * 0.54, 0.36, lz * 0.21);
        leg.castShadow = true; g.add(leg);
      }
    }
    // 横杆
    var bar1 = new THREE.Mesh(boxGeo(1.08, 0.04, 0.04), mats.blue);
    bar1.position.set(0, 0.14, -0.21); g.add(bar1);
    var bar2 = bar1.clone(); bar2.position.z = 0.21; g.add(bar2);
    // 桌斗
    var box = new THREE.Mesh(boxGeo(1.02, 0.16, 0.38), mats.cream);
    box.position.set(0, 0.54, 0.0); box.castShadow = true; box.receiveShadow = true; g.add(box);
    // 椅子
    var c1 = makeChair(-0.3, 0.44, rr(-0.07, 0.07));
    var c2 = makeChair(0.3, 0.44, rr(-0.07, 0.07));
    // 把椅子挂到桌组上（重新设置局部坐标）
    scene.remove(c1); scene.remove(c2);
    c1.position.set(-0.3, 0, 0.44); c2.position.set(0.3, 0, 0.44);
    g.add(c1); g.add(c2);
    // 书和桌面东西
    var stacks = rnd() < 0.35 ? 2 : 1;
    for (var s = 0; s < stacks; s++) {
      var bx = s === 0 ? rr(-0.35, -0.05) : rr(0.1, 0.4);
      addBookStack(g, bx, rr(-0.14, 0.02), 2 + Math.floor(rnd() * 3));
    }
    if (rnd() < 0.42) addWaterBottle(g, rr(0.05, 0.45), rr(0.02, 0.16));
    if (rnd() < 0.5) addTangerine(g, rr(-0.42, -0.18), rr(-0.15, 0.06));
    if (rnd() < 0.24) addBanana(g, rr(-0.3, 0.3), rr(-0.08, 0.12));
    if (rnd() < 0.45) addSnack(g, rr(-0.4, 0.4), rr(0.1, 0.2));
    if (rnd() < 0.22) {
      var pc = new THREE.Mesh(boxGeo(0.18, 0.04, 0.075), mats.bagBlue);
      pc.position.set(rr(-0.42, 0.42), 0.7925, rr(-0.18, 0.1));
      pc.rotation.y = rr(-0.4, 0.4);
      pc.castShadow = false;
      g.add(pc);
    }
    scene.add(g);
    walkBoxes.push({ x0: x - 0.68, x1: x + 0.68, z0: z - 0.34, z1: z + 0.9 });
    return g;
  }

  var cols = [-3.2, -1.9, 1.9, 3.2];
  var rows = [-1.75, -0.6, 0.55, 1.7, 2.85];
  for (var ri = 0; ri < rows.length; ri++) {
    for (var ci = 0; ci < cols.length; ci++) {
      makeDeskGroup(cols[ci], rows[ri]);
    }
  }

  // 几个书包
  makeBackpack(-3.5, -1.75 + 0.44, mats.bag);
  makeBackpack(2.2, 0.55 + 0.44, mats.bagRed);
  makeBackpack(3.5, 1.7 + 0.44, mats.bagBlue);
  makeBackpack(-2.2, 2.85 + 0.44, mats.bag);

  /* ---------- 吊顶灯、吊扇 ---------- */
  var fanRotors = [];
  // 灯
  var lightPositions = [];
  for (var lx2 = -1; lx2 <= 1; lx2 += 2) {
    for (var lz2 = -3; lz2 <= 3; lz2 += 2) {
      var px = lx2 * 2.2, pz = lz2;
      addBox(1.16, 0.022, 0.64, mats.ledFrame, px, ROOM.h - 0.032, pz, { cast: false });
      addPlane(1.08, 0.56, mats.led, px, ROOM.h - 0.046, pz, { rx: Math.PI / 2, receive: false });
      lightPositions.push([px, pz]);
    }
  }
  // 吊扇
  function makeFan(x, z) {
    var g = new THREE.Group();
    g.position.set(x, ROOM.h, z);
    var rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.22, 8), mats.white);
    rod.position.y = -0.11; rod.castShadow = false; g.add(rod);
    var motor = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.085, 0.10, 18), mats.white);
    motor.position.y = -0.26; motor.castShadow = true; g.add(motor);
    var rotor = new THREE.Group();
    rotor.position.y = -0.30;
    var bladeGeo = new THREE.BoxGeometry(0.62, 0.016, 0.15);
    for (var i = 0; i < 3; i++) {
      var arm = new THREE.Group();
      arm.rotation.y = i * Math.PI * 2 / 3;
      var blade = new THREE.Mesh(bladeGeo, mats.white);
      blade.position.x = 0.40;
      blade.castShadow = true;
      arm.add(blade);
      rotor.add(arm);
    }
    g.add(rotor);
    scene.add(g);
    fanRotors.push(rotor);
  }
  makeFan(-2.3, 0.2);
  makeFan(0, 0.2);
  makeFan(2.3, 0.2);

  /* ---------- 灯光 ---------- */
  scene.add(new THREE.HemisphereLight(0xe6f2ff, 0xb6ad99, 0.68));
  scene.add(new THREE.AmbientLight(0xffffff, 0.13));
  var sun = new THREE.DirectionalLight(0xfff0d6, 1.0);
  sun.position.set(-8, 9, -6);
  sun.target.position.set(0, 1, 0);
  scene.add(sun.target);
  sun.castShadow = shadows;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -8;
  sun.shadow.camera.right = 8;
  sun.shadow.camera.top = 8;
  sun.shadow.camera.bottom = -8;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 30;
  sun.shadow.bias = -0.0004;
  scene.add(sun);
  // 吊顶补光
  for (var li = 0; li < lightPositions.length; li++) {
    if (li % 2 !== 0 && lightPositions.length > 4) continue;
    var lp = lightPositions[li];
    var point = new THREE.PointLight(0xf3f8ff, 0.30, 8.5, 1.8);
    point.position.set(lp[0], 2.70, lp[1]);
    scene.add(point);
  }
  // 讲台附近暖补光
  var warm = new THREE.PointLight(0xffe6c4, 0.18, 6, 2);
  warm.position.set(0, 1.4, -2.9);
  scene.add(warm);

  /* ---------- 相机与控制 ---------- */
  var views = {
    back: { x: 0, z: 3.18, yaw: 0, pitch: -0.03, fov: 62 },
    front: { x: 0, z: -2.45, yaw: Math.PI, pitch: 0.0, fov: 62 },
    left: { x: 0, z: 0.2, yaw: Math.PI / 2, pitch: 0.02, fov: 62 },
    right: { x: 0, z: 0.2, yaw: -Math.PI / 2, pitch: 0.02, fov: 62 },
    rear: { x: 0, z: 0.0, yaw: Math.PI, pitch: 0.03, fov: 62 }
  };
  if (window.innerWidth / window.innerHeight < 0.85) {
    views.back.fov = 78;
    views.front.fov = 78;
    views.left.fov = 82;
    views.right.fov = 82;
    views.rear.fov = 78;
  }
  var initial = views[params.get('view') || 'back'] || views.back;
  var pos = new THREE.Vector3(initial.x, EYE, initial.z);
  var posTarget = pos.clone();
  var yaw = initial.yaw, yawTarget = initial.yaw;
  var pitch = initial.pitch, pitchTarget = initial.pitch;
  var fovTarget = initial.fov;
  var auto = false, jumping = false;
  camera.fov = initial.fov;
  camera.updateProjectionMatrix();

  function snap() {
    pos.copy(posTarget);
    yaw = yawTarget;
    pitch = pitchTarget;
    camera.position.copy(pos);
    camera.rotation.x = pitch;
    camera.rotation.y = yaw;
    camera.fov = fovTarget;
    camera.updateProjectionMatrix();
  }

  function blocked(x, z) {
    var r = 0.24;
    if (x < LEFT + 0.38 || x > RIGHT - 0.38 || z < FRONT + 0.38 || z > BACK - 0.38) return true;
    for (var i = 0; i < walkBoxes.length; i++) {
      var b = walkBoxes[i];
      if (x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r) return true;
    }
    return false;
  }

  function moveBy(dx, dz) {
    var nx = posTarget.x + dx;
    if (!blocked(nx, posTarget.z)) posTarget.x = nx;
    var nz = posTarget.z + dz;
    if (!blocked(posTarget.x, nz)) posTarget.z = nz;
    posTarget.y = EYE;
  }

  var keys = Object.create(null);
  window.addEventListener('keydown', function (e) {
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'].indexOf(e.code) >= 0) {
      keys[e.code] = true;
      if (e.code.indexOf('Arrow') === 0) e.preventDefault();
    }
  });
  window.addEventListener('keyup', function (e) { keys[e.code] = false; });
  window.addEventListener('blur', function () { keys = Object.create(null); });

  var moveInput = { forward: false, back: false, left: false, right: false };

  var canvas = renderer.domElement;
  var pointers = new Map();
  var dragId = null;
  var dragLastX = 0, dragLastY = 0;
  var pinchStartDist = 0, pinchStartFov = 62;

  function stopAuto() {
    if (!auto) return;
    auto = false;
    autoBtn.classList.remove('active');
    autoBtn.textContent = '自动环视';
  }

  function setAuto(v) {
    auto = v;
    autoBtn.classList.toggle('active', v);
    autoBtn.textContent = v ? '停止环视' : '自动环视';
  }

  canvas.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    stopAuto();
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
    canvas.classList.add('dragging');
    if (pointers.size === 1) {
      dragId = e.pointerId;
      dragLastX = e.clientX;
      dragLastY = e.clientY;
    } else if (pointers.size === 2) {
      var pts = Array.from(pointers.values());
      pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinchStartFov = fovTarget;
      dragId = null;
    }
  });

  function updatePointer(id, x, y) {
    if (pointers.has(id)) pointers.set(id, { x: x, y: y });
  }

  window.addEventListener('pointermove', function (e) {
    if (!pointers.has(e.pointerId)) return;
    updatePointer(e.pointerId, e.clientX, e.clientY);
    if (pointers.size === 2) {
      var pts = Array.from(pointers.values());
      var d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (pinchStartDist > 0) {
        fovTarget = clamp(pinchStartFov * (pinchStartDist / Math.max(d, 1)), 30, 88);
      }
      return;
    }
    if (pointers.size === 1 && e.pointerId === dragId) {
      var dx = e.clientX - dragLastX;
      var dy = e.clientY - dragLastY;
      dragLastX = e.clientX;
      dragLastY = e.clientY;
      yawTarget -= dx * 0.003;
      pitchTarget -= dy * 0.003;
      pitchTarget = clamp(pitchTarget, -1.12, 1.12);
    }
  });

  function releasePointer(e) {
    pointers.delete(e.pointerId);
    if (pointers.size === 0) {
      dragId = null;
      canvas.classList.remove('dragging');
    } else if (pointers.size === 1) {
      var p = Array.from(pointers.entries())[0];
      dragId = p[0];
      dragLastX = p[1].x;
      dragLastY = p[1].y;
      pinchStartDist = 0;
    }
  }
  window.addEventListener('pointerup', releasePointer);
  window.addEventListener('pointercancel', releasePointer);

  canvas.addEventListener('wheel', function (e) {
    e.preventDefault();
    fovTarget = clamp(fovTarget + e.deltaY * 0.018, 30, 88);
  }, { passive: false });

  // 手机方向键
  Array.prototype.forEach.call(document.querySelectorAll('.dpad button[data-move]'), function (btn) {
    var dir = btn.getAttribute('data-move');
    function down(e) {
      e.preventDefault();
      stopAuto();
      moveInput[dir] = true;
      try { btn.setPointerCapture(e.pointerId); } catch (err) {}
    }
    function up(e) {
      moveInput[dir] = false;
    }
    btn.addEventListener('pointerdown', down);
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
  });

  function setView(name) {
    if (jumping) return;
    var v = views[name];
    if (!v) return;
    stopAuto();
    jumping = true;
    fade.classList.add('on');
    setTimeout(function () {
      posTarget.set(v.x, EYE, v.z);
      yawTarget = v.yaw;
      pitchTarget = v.pitch;
      fovTarget = v.fov;
      snap();
      fade.classList.remove('on');
      setTimeout(function () { jumping = false; }, 180);
    }, 175);
  }

  Array.prototype.forEach.call(document.querySelectorAll('[data-view]'), function (btn) {
    btn.addEventListener('click', function () {
      var name = btn.getAttribute('data-view');
      setView(name === 'reset' ? 'back' : name);
    });
  });
  autoBtn.addEventListener('click', function () {
    if (jumping) return;
    setAuto(!auto);
  });

  window.addEventListener('resize', function () {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  /* ---------- 动画 ---------- */
  var clock = new THREE.Clock();
  var t0 = 0;

  function animate() {
    requestAnimationFrame(animate);
    var dt = Math.min(clock.getDelta(), 0.05);
    t0 += dt;

    if (!jumping) {
      // 键盘转头
      var turnSpeed = 1.55;
      if (keys.ArrowLeft) yawTarget += turnSpeed * dt;
      if (keys.ArrowRight) yawTarget -= turnSpeed * dt;
      if (keys.ArrowUp) pitchTarget += 1.05 * dt;
      if (keys.ArrowDown) pitchTarget -= 1.05 * dt;
      pitchTarget = clamp(pitchTarget, -1.12, 1.12);

      // 自动环视
      if (auto) yawTarget += 0.16 * dt;

      // 走动
      var mf = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0) + (moveInput.forward ? 1 : 0) - (moveInput.back ? 1 : 0);
      var ms = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + (moveInput.right ? 1 : 0) - (moveInput.left ? 1 : 0);
      if (mf || ms) {
        var len = Math.hypot(mf, ms);
        if (len > 0) {
          mf /= len; ms /= len;
          var speed = (keys.ShiftLeft || keys.ShiftRight) ? 3.4 : 2.35;
          var fx = -Math.sin(yawTarget), fz = -Math.cos(yawTarget);
          var rx = Math.cos(yawTarget), rz = -Math.sin(yawTarget);
          moveBy((fx * mf + rx * ms) * speed * dt, (fz * mf + rz * ms) * speed * dt);
        }
      }
      posTarget.y = EYE;
    }

    // 平滑跟随
    var k = 1 - Math.exp(-14 * dt);
    yaw += (yawTarget - yaw) * k;
    pitch += (pitchTarget - pitch) * k;
    pos.lerp(posTarget, k);
    camera.position.copy(pos);
    camera.rotation.x = pitch;
    camera.rotation.y = yaw;
    if (Math.abs(camera.fov - fovTarget) > 0.002) {
      camera.fov += (fovTarget - camera.fov) * k;
      camera.updateProjectionMatrix();
    }

    // 吊扇
    for (var i = 0; i < fanRotors.length; i++) fanRotors[i].rotation.y += dt * (1.5 + i * 0.18);

    renderer.render(scene, camera);
  }

  // 先渲染一帧，再收起加载层
  snap();
  if (still) {
    loader.classList.add('hide');
    loader.style.display = 'none';
  }
  window.__room = { scene: scene, camera: camera, renderer: renderer, pos: pos };
  try {
    renderer.render(scene, camera);
    document.body.setAttribute('data-render', 'ok');
    document.body.setAttribute('data-calls', String(renderer.info.render.calls));
    document.body.setAttribute('data-tris', String(renderer.info.render.triangles));
    document.body.setAttribute('data-lost', String(renderer.getContext().isContextLost()));
    document.body.setAttribute('data-camera', camera.position.toArray().join(','));
    if (params.get('save') === '1') {
      document.body.setAttribute('data-img', renderer.domElement.toDataURL('image/png'));
    }
    if (params.get('flat') === '1') {
      var flat = document.createElement('img');
      flat.alt = '';
      flat.src = renderer.domElement.toDataURL('image/png');
      flat.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:1';
      renderer.domElement.style.visibility = 'hidden';
      document.getElementById('scene').appendChild(flat);
    }
  } catch (e) {
    document.body.setAttribute('data-render', 'ERR ' + (e && e.message));
  }
  requestAnimationFrame(function () {
    setTimeout(function () { loader.classList.add('hide'); }, 120);
  });
  if (!still) animate();
})();
