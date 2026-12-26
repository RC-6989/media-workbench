const assets = Promise.all([
  document.fonts.load("66px Hand"),
  ...["peak", "lake"].map((k) => document.getElementById(k).decode()),
]);
export async function paint(canvas, id) {
  await assets;
  const c = canvas.getContext("2d"),
    peak = document.getElementById("peak"),
    lake = document.getElementById("lake");
  c.scale(1.5, 1.5);
  const bg = {
    strip: "#dce8ff",
    pen: "#ddd9ff",
    clean: "#dbf4ec",
    cuts: "#dce8ff",
    light: "#1e2357",
    finish: "#fce0e3",
    motion: "#ffe5cc",
    ink: "#dcd7fe",
    diff: "#ccf1e6",
    hum: "#e0dbff", room:"#d3eee8", stereo:"#d6e7ff",
    scan: "#fbe6c5",
    track: "#d6e9ff",
    redact: "#fddddd",
    frames: "#dae3f2",
    palette: "#f6e3fa",
    trim: "#ceeff4",
    resize: "#e1ecd1",
  }[id];
  const box = (x, y, w, h, f) => {
    c.fillStyle = f;
    c.fillRect(x, y, w, h);
  };
  const line = (points, color, w = 2) => {
    c.beginPath();
    for (const [x, y] of points) c.lineTo(x, y);
    c.strokeStyle = color;
    c.lineWidth = w;
    c.stroke();
  };
  const circle = (x, y, r, color) => {
    c.beginPath();
    c.arc(x, y, r, 0, 7);
    c.fillStyle = color;
    c.fill();
  };
  const shadow = () => {
    c.shadowColor = "#19274435";
    c.shadowOffsetY = 10;
    c.shadowBlur = 20;
  };
  const flat = () => {
    c.shadowColor = "transparent";
  };
  const mark = (x, y, w, h, color = "#345afa") => {
    c.strokeStyle = color;
    c.lineWidth = 2;
    c.strokeRect(x, y, w, h);
    for (let a of [x, x + w])
      for (let b of [y, y + h]) {
        box(a - 5, b - 5, 10, 10, "white");
        c.strokeRect(a - 5, b - 5, 10, 10);
      }
  };
  box(0, 0, 600, 300, bg);
  for (let i = 0; i < 600; i += 30) {
    box(i, 0, 1, 300, "#374d8710");
    box(0, i, 600, 1, "#374d8710");
  }
  function page() {
    box(0, 0, 300, 360, "#fffffc");
    flat();
    box(22, 24, 154, 11, "#283043");
    box(22, 43, 96, 4, "#788290");
    for (let i = 0; i < 7; i++)
      box(22, 65 + i * 9, 250 - ((i * 67) % 42), 3, "#828996");
    c.filter = "grayscale(1)";
    c.drawImage(peak, 22, 138, 254, 133);
    c.filter = "none";
    for (let i = 0; i < 6; i++)
      box(22, 283 + i * 10, 250 - ((i * 51) % 40), 3, "#828996");
  }
  if (id === "pen") {
    c.translate(300, 150);
    c.rotate(-0.08);
    shadow();
    box(-217, -105, 434, 220, "#fffffd");
    flat();
    for (let y = -83; y < 114; y += 28) box(-217, y, 434, 1, "#aebdde");
    c.lineJoin = "round";
    c.lineCap = "round";
    const stroke = new Path2D(
      "M-160 28 Q-94 -14 -99 -50 C-104 -79 -146 6 -140 34 C-91 -35 -147 80 -70 8 C-32 -33 -39 19 -83 22 Q-74 64 -14 -12 C35 -84 -18 -81 -30 21 C-18 64 78 -85 44 -59 Q19 -29 11 25 Q18 49 64 6 C87 -13 54 66 47 30 Q45 2 80 4 Q90 22 118 8",
    );
    c.lineWidth = 5;
    c.strokeStyle = "#324bd6";
    c.stroke(stroke);
    for (let [x, y] of [
      [-160, 28],
      [-99, -50],
      [-140, 34],
      [-70, 8],
      [-30, 21],
      [11, 25],
      [80, 4],
      [118, 8],
    ]) {
      circle(x, y, 6, "#345afa");
      circle(x, y, 3, "white");
    }
    c.translate(118, 8);
    c.rotate(0.56);
    shadow();
    box(-12, -206, 24, 175, "#202940");
    flat();
    box(-12, -70, 24, 17, "#54e9d9");
    box(-7, -206, 4, 130, "#ffffff48");
    c.fillStyle = "#878d9b";
    c.fill(new Path2D("M-12 -31 L0 0 L12 -31Z"));
    circle(0, 0, 3, "#172437");
  } else if (id === "light") {
    c.shadowBlur = 18;
    for (let j = 0; j < 7; j++) {
      let f = ["#8c67ff", "#48dbfd", "#ff7fc6"][j % 3];
      c.shadowColor = f;
      c.beginPath();
      c.moveTo(-20, 185 + 9 * j);
      c.bezierCurveTo(315, 5 + 9 * j, 170, 345, 340, 220 - j * 14);
      c.bezierCurveTo(560, 12, 140, -18 + 12 * j, 285, 135);
      c.quadraticCurveTo(380, 242, 620, 114 + j * 12);
      c.strokeStyle = f;
      c.lineWidth = 3;
      c.stroke();
    }
  } else if (id === "finish") {
    for (let i = 0; i < 8; i++) {
      box(0, i * 44, 600, 40, "#e68675");
      let x = 125 + ((i * 83) % 330);
      c.save();
      c.translate(x, 20 + i * 44);
      c.scale(2.5, 1);
      circle(0, 0, 15, ["#1f386a", "#ffda55", "#364ec1"][i % 3]);
      box(-4, -15, 5, 30, "white");
      c.restore();
    }
    box(299, 0, 4, 300, "white");
  } else if (id === "cuts") {
    c.translate(-22, 59);
    c.rotate(-0.065);
    box(0, 0, 700, 232, "#212535");
    for (let x = 0; x < 700; x += 27) {
      box(x, 7, 16, 11, bg);
      box(x, 213, 16, 11, bg);
    }
    for (let i = 0; i < 3; i++)
      c.drawImage(i === 1 ? lake : peak, i * 218, 26, 210, 179);
    box(211, -18, 4, 266, "#ff6156");
    circle(213, -18, 9, "#ff6156");
  } else if (id === "clean") {
    shadow();
    c.drawImage(lake, 96, 20, 408, 264);
    flat();
    for (let i = 0; i < 3; i++) {
      c.globalAlpha = 1 - i * 0.32;
      let x = 154 + i * 64;
      circle(x, 179, 10, "#202443");
      line(
        [
          [x, 189],
          [x, 228],
        ],
        "#202443",
        18,
      );
      line(
        [
          [x - 10, 258],
          [x, 215],
          [x + 14, 258],
        ],
        "#202443",
        8,
      );
    }
    c.globalAlpha = 1;
    box(298, 20, 4, 264, "white");
    circle(300, 150, 16, "white");
    line(
      [
        [295, 144],
        [295, 156],
      ],
      "#111",
    );
    line(
      [
        [305, 144],
        [305, 156],
      ],
      "#111",
    );
  } else if (id === "strip") {
    for (let i = 0; i < 8; i++) {
      c.save();
      c.translate(111 + i * 49, [59, 22, 49, 16, 36, 56, 12, 38][i]);
      c.rotate([-0.14, 0.04, -0.05, 0.02, -0.02, 0.09, 0.03, 0.14][i]);
      shadow();
      box(0, 0, 39, 360, "white");
      flat();
      c.beginPath();
      c.rect(0, 0, 39, 360);
      c.clip();
      c.translate(-i * 37.5, 0);
      page();
      c.restore();
    }
  } else if (id === "motion" || id === "track") {
    const pt = (t) => [48 + 499 * t, 243 - 171 * Math.sin(t * 3.14)];
    c.setLineDash([6, 6]);
    line(
      Array.from({ length: 101 }, (_, i) => pt(i / 100)),
      "#88420f88",
    );
    c.setLineDash([]);
    for (let i = 0; i < 8; i++) {
      let [x, y] = pt(i / 8);
      c.save();
      c.globalAlpha = 0.11 + 0.89 * (i / 7) ** 2;
      c.translate(x, y);
      c.rotate(i * 0.65);
      let g = c.createRadialGradient(-17, -14, 4, 0, 0, 41);
      g.addColorStop(0, "#ffa03d");
      g.addColorStop(0.65, "#ef6415");
      g.addColorStop(1, "#963309");
      circle(0, 0, 40, g);
      c.clip();
      for (let a = -39; a < 40; a += 3)
        for (let b = -39; b < 40; b += 3) circle(a, b, 0.8, "#6e210758");
      for (let j of [-1, 1]) {
        c.beginPath();
        c.moveTo(j * 16, -40);
        c.bezierCurveTo(j * 40, -14, j * 40, 20, j * 15, 40);
        c.lineWidth = 3;
        c.strokeStyle = "#381e19";
        c.stroke();
      }
      line(
        [
          [-40, 0],
          [40, 0],
        ],
        "#381e19",
        3,
      );
      line(
        [
          [0, -40],
          [0, 40],
        ],
        "#381e19",
        3,
      );
      c.restore();
    }
    if (id === "track") mark(438, 130, 94, 94);
  } else if (id === "ink") {
    c.translate(300, 150);
    c.rotate(-0.09);
    shadow();
    box(-201, -103, 402, 226, "#fffefa");
    flat();
    for (let i = -78; i < 120; i += 30) box(-201, i, 402, 1, "#acbddb");
    box(-156, -103, 1, 226, "#f3a1ac");
    c.font = "74px Hand";
    c.fillStyle = "#2446b4";
    c.textAlign = "center";
    c.fillText("Hello world", 12, 17);
    c.strokeStyle = "#2446b4";
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(-120, 40);
    c.quadraticCurveTo(23, 23, 146, 37);
    c.stroke();
    c.setLineDash([6, 4]);
    mark(-151, -60, 325, 122);
  } else if (id === "diff" || id === "frames" || id === "resize") {
    for (let i = 0; i < 2; i++) {
      c.save();
      c.translate(77 + 185 * i, 32 + 54 * i);
      c.rotate(i ? 0.065 : -0.065);
      shadow();
      box(-7, -7, 278, 190, "white");
      flat();
      c.drawImage(id === "frames" && i ? peak : lake, 0, 0, 264, 176);
      if (i && id === "diff") {
        box(99, 27, 70, 44, "#ffc84755");
        mark(99, 27, 70, 44, "#ffc528");
        mark(39, 108, 44, 30, "#ffc528");
      }
      c.restore();
    }
  } else if(id==="room"){
    for(let j=0;j<7;j++){
      c.beginPath();c.ellipse(300,153,35+j*31,20+j*15,-.15,0,Math.PI*2);
      c.strokeStyle="rgba(12,115,99,"+(1-j*.125)+")";c.lineWidth=4;c.stroke();
    }
    circle(300,153,17,"#0e665d");circle(300,153,8,"white");
  } else if(id==="stereo"){
    for(let k=0;k<2;k++)for(let j=0;j<110;j++){
      const v=3+Math.abs(Math.sin(j*.096-k*.85)**3)*49*(.65+.35*Math.cos(j*4));
      box(76+4*j,90+k*120-v,2.6,2*v,k?"#7044ec":"#1363d9");
    }
    line([[272,30],[272,270]],"#277cec",2);line([[308,30],[308,270]],"#6741da",2);
  } else if(id==="hum"){
    box(197, 30, 190, 240, "#5559fe20");
    for (let i = 0; i < 115; i++) {
      let x = i * 4 + 72,
        h =
          4 +
          98 *
            (0.55 + 0.45 * Math.cos(i * 7.33)) *
            Math.abs(Math.sin(i * 0.096) ** 3);
      box(x, 150 - h, 2.6, h * 2, x < 197 || x > 387 ? "#8a8fd6" : "#403cf1");
    }
    for (let x of [197, 387]) {
      box(x, 30, 2, 240, "#4942ea");
      box(x - 5, 29, 12, 14, "#4942ea");
    }
  } else if (id === "palette") {
    shadow();
    c.drawImage(lake, 131, 29, 338, 225);
    flat();
    ["#22403f", "#61958c", "#b3c19f", "#f5ca99", "#d28c65"].forEach((f, i) =>
      box(140 + 64 * i, 212, 64, 53, f),
    );
  } else {
    c.translate(154, 24);
    c.rotate(-0.035);
    shadow();
    page();
    if (id === "redact") {
      box(50, 57, 158, 18, "black");
      box(100, 97, 145, 18, "black");
      box(20, 19, 202, 22, "black");
    } else {
      mark(8, 8, 284, 246);
      box(-35, 145, 370, 5, "#305dff");
      box(-35, 113, 370, 32, "#315df620");
    }
  }
}
