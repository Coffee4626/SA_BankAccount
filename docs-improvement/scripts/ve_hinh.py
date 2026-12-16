"""Vẽ toàn bộ hình trong docs-improvement từ số liệu ở ket-qua/.

Cách chạy (từ gốc repo):
    python docs-improvement/scripts/ve_hinh.py

Cần: matplotlib, pandas. Hình ghi vào docs-improvement/images/hinh-*.png.
Font: Avenir Next (macOS), nếu không có thì dùng DejaVu Sans.
"""
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from matplotlib import font_manager
from matplotlib.colors import LinearSegmentedColormap, to_rgb

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "ket-qua"
OUT = ROOT / "images"
OUT.mkdir(exist_ok=True)

# Bảng màu theo vai trò: xanh = tốt hơn / bản mới, đất nung = xấu hơn, vàng = mốc, xám = nền.
BLUE = "#4A6A9C"
BLUE_LIGHT = "#C9D5E8"
RED = "#B0655A"
RED_LIGHT = "#EBCBC4"
GOLD = "#C49A5A"
GREY = "#9A9A9A"
GRID = "#E4E4E4"
INK = "#222222"
MUTED = "#5E5E5E"

FONT = "Avenir Next" if any(f.name == "Avenir Next" for f in font_manager.fontManager.ttflist) else "DejaVu Sans"
plt.rcParams.update({
    "font.family": [FONT, "Arial Unicode MS", "DejaVu Sans"],  # fallback cho ký tự như →
    "font.size": 10.5,
    "axes.edgecolor": "#BBBBBB",
    "axes.linewidth": 0.8,
    "axes.spines.top": False,
    "axes.spines.right": False,
    "axes.titlelocation": "left",
    "xtick.color": MUTED,
    "ytick.color": INK,
    "xtick.major.size": 0,
    "ytick.major.size": 0,
    "legend.frameon": False,
    "savefig.dpi": 200,
    "savefig.facecolor": "white",
})


def vn(x, digits=1):
    """Số kiểu Việt Nam: dấu phẩy thập phân, dấu chấm nghìn."""
    s = f"{x:,.{digits}f}"
    return s.replace(",", "_").replace(".", ",").replace("_", ".")


def pct(x, digits=0):
    sign = "+" if x > 0 else "−" if x < 0 else ""
    return sign + vn(abs(x), digits) + "%"


def panel(ax, letter, title, subtitle=None):
    """Tiêu đề panel kiểu bài báo: chữ cái xám, tiêu đề đậm, dòng phụ xám."""
    top = 30 if subtitle else 12
    ax.annotate(letter, (0, 1), xycoords="axes fraction", xytext=(0, top), textcoords="offset points",
                fontsize=13, fontweight="bold", color=GREY, va="bottom")
    ax.annotate(title, (0, 1), xycoords="axes fraction", xytext=(16, top), textcoords="offset points",
                fontsize=13, fontweight="bold", color=INK, va="bottom")
    if subtitle:
        ax.annotate(subtitle, (0, 1), xycoords="axes fraction", xytext=(0, 10), textcoords="offset points",
                    fontsize=10, color=MUTED, va="bottom")


def gradient_barh(ax, y, width, height=0.55, color=BLUE, left=0.0):
    """Cột ngang chuyển màu nhạt → đậm theo chiều dài, giống hình mẫu."""
    if width == 0:
        return
    light = tuple(0.25 * np.array(to_rgb(color)) + 0.75)
    cmap = LinearSegmentedColormap.from_list("g", [light, color])
    x0, x1 = (left, left + width) if width > 0 else (left + width, left)
    grad = np.linspace(0, 1, 256).reshape(1, -1)
    if width < 0:
        grad = grad[:, ::-1]
    ax.imshow(grad, extent=(x0, x1, y - height / 2, y + height / 2), aspect="auto", cmap=cmap, zorder=2)


def gradient_barv(ax, x, height, width=0.6, color=BLUE, bottom=0.0):
    if height == 0:
        return
    light = tuple(0.25 * np.array(to_rgb(color)) + 0.75)
    cmap = LinearSegmentedColormap.from_list("g", [light, color])
    y0, y1 = (bottom, bottom + height) if height > 0 else (bottom + height, bottom)
    grad = np.linspace(0, 1, 256).reshape(-1, 1)
    if height < 0:
        grad = grad[::-1]
    ax.imshow(grad, extent=(x - width / 2, x + width / 2, y0, y1), aspect="auto", cmap=cmap, origin="lower",
              zorder=2)


def clean(ax, grid_axis="x"):
    ax.minorticks_off()
    for side in ("left", "bottom"):
        ax.spines[side].set_visible(False)
    if grid_axis:
        ax.grid(axis=grid_axis, color=GRID, linewidth=0.8, zorder=0)
    ax.set_axisbelow(True)


def save(fig, name):
    path = OUT / f"{name}.png"
    fig.savefig(path, bbox_inches="tight", pad_inches=0.15)
    plt.close(fig)
    print("saved", path.relative_to(ROOT))


def legend_marks(ax, items, y=-0.15, x0=0.0, step=None, ncol=None):
    """Chú giải nằm ngang dưới panel: (kiểu, màu, nhãn). kiểu: 'o', 's' hoặc kiểu đường."""
    from matplotlib.lines import Line2D
    handles = []
    for kind, color, label in items:
        if kind in ("o", "s"):
            handles.append(Line2D([], [], ls="none", marker=kind, color=color, ms=8, label=label))
        else:
            handles.append(Line2D([], [], ls=kind, color=color, lw=2.2, label=label))
    ax.legend(handles=handles, loc="upper left", bbox_to_anchor=(x0, y), ncol=ncol or len(handles), fontsize=9.5,
              handletextpad=0.4, columnspacing=1.4, borderaxespad=0)


def log_axis(ax, ticks, axis="x"):
    from matplotlib.ticker import FixedLocator, FuncFormatter, NullLocator
    target = ax.xaxis if axis == "x" else ax.yaxis
    target.set_major_locator(FixedLocator(ticks))
    target.set_major_formatter(FuncFormatter(lambda v, _: vn(v, 0)))
    target.set_minor_locator(NullLocator())


def peak(df, target, workload):
    rows = df[(df.target == target) & (df.workload == workload)]
    return rows.success_rps.max()


def at(df, target, workload, vus, col):
    return df[(df.target == target) & (df.workload == workload) & (df.vus == vus)][col].iloc[0]


# ---------------------------------------------------------------- số liệu
d12 = pd.read_csv(DATA / "dot-1-2" / "summary-per-service.csv")
d12b = pd.read_csv(DATA / "dot-1-2" / "summary-all-services.csv")
pool = pd.read_csv(DATA / "dot-1-2-pool" / "summary-per-service.csv")
cost = pd.read_csv(DATA / "dot-3-chi-phi" / "summary-per-service.csv")
cte = pd.read_csv(DATA / "dot-3-ghi-1-cau-sql" / "summary-per-service.csv")
d4 = pd.read_csv(DATA / "dot-4" / "summary-per-service.csv")
d4b = pd.read_csv(DATA / "dot-4" / "summary-all-services.csv")
w_dir = DATA / "dot-4-so-tien-trinh"
w4 = pd.read_csv(w_dir / "summary-per-service.csv") if (w_dir / "summary-per-service.csv").exists() else None
w4b = pd.read_csv(w_dir / "summary-all-services.csv") if (w_dir / "summary-all-services.csv").exists() else None

WORKLOAD_VN = {"login": "Đăng nhập", "list": "Xem danh sách", "debit": "Rút cùng 1 tài khoản",
               "transfer": "Chuyển tiền 10 cặp", "transfer_hot": "Chuyển vào 1 tài khoản"}
OP_VN = {"list_accounts": "Xem danh sách", "account_detail": "Xem chi tiết", "list_transactions": "Lịch sử giao dịch",
         "deposit": "Nạp", "withdraw": "Rút", "transfer": "Chuyển", "login": "Đăng nhập", "register": "Đăng ký",
         "open_account": "Mở tài khoản", "close_account": "Đóng tài khoản"}


# ---------------------------------------------------------------- hình 1: tổng quan
# Danh sách việc theo đợt, khớp bảng trong README §2.
WORK = {
    "Đợt 1": {"Tốc độ": 3, "Chịu tải": 1, "Bảo mật": 1, "Nghiệp vụ": 2},
    "Đợt 2": {"Tốc độ": 0, "Chịu tải": 3, "Bảo mật": 4, "Nghiệp vụ": 1},
    "Đợt 3": {"Tốc độ": 1, "Chịu tải": 0, "Bảo mật": 2, "Nghiệp vụ": 0},
    "Đợt 4": {"Tốc độ": 1, "Chịu tải": 1, "Bảo mật": 1, "Nghiệp vụ": 0},
}
AREA_COLORS = {"Tốc độ": BLUE, "Chịu tải": "#86A1C8", "Bảo mật": GOLD, "Nghiệp vụ": RED}


def hinh_tong_quan():
    rows = [  # (nhãn, đợt, % thay đổi so với bản ngay trước, +1 cao là tốt / -1 thấp là tốt)
        ("Đăng nhập 1 người: p95", "Đợt 1",
         (at(d12, "improved-v2", "login", 1, "p95_ms") / at(d12, "baseline", "login", 1, "p95_ms") - 1) * 100, -1),
        ("Đăng nhập: tối đa/giây*", "Đợt 1",
         (peak(d12, "improved-no-bulkhead", "login") / peak(d12, "baseline", "login") - 1) * 100, 1),
        ("Toàn hệ thống: thành công/giây", "Đợt 1–2", (238.6 / 127.1 - 1) * 100, 1),
        ("Rút cùng 1 tài khoản: đỉnh", "Đợt 3",
         (peak(cte, "audit-cte", "debit") / peak(cte, "before", "debit") - 1) * 100, 1),
        ("Chuyển tiền 10 cặp: đỉnh", "Đợt 3",
         (peak(cte, "audit-cte", "transfer") / peak(cte, "before", "transfer") - 1) * 100, 1),
        ("Xem danh sách: đỉnh", "Đợt 4", (peak(d4, "round4", "list") / peak(d4, "round3", "list") - 1) * 100, 1),
        ("Chuyển tiền 10 cặp: đỉnh", "Đợt 4",
         (peak(d4, "round4", "transfer") / peak(d4, "round3", "transfer") - 1) * 100, 1),
    ]
    fig, (a, b) = plt.subplots(1, 2, figsize=(12, 4.3), gridspec_kw={"width_ratios": [1.5, 1], "wspace": 0.45})
    n = len(rows)
    for i, (label, dot, change, good) in enumerate(rows):
        y = n - 1 - i
        color = BLUE if change * good > 0 else RED
        shown = min(abs(change), 120) * np.sign(change)
        gradient_barh(a, y, shown, color=color)
        txt = pct(change) if abs(change) <= 120 else f"×{vn(change / 100 + 1, 1)}"
        a.text(shown + (4 if shown > 0 else -4), y, txt, va="center", ha="left" if shown > 0 else "right",
               fontsize=10.5, color=color, fontweight="bold")
        a.annotate(dot, (1, y), xycoords=("axes fraction", "data"), xytext=(8, 0), textcoords="offset points",
                   va="center", fontsize=9.5, color=MUTED)
    a.annotate("Đợt", (1, n - 0.3), xycoords=("axes fraction", "data"), xytext=(8, 0), textcoords="offset points",
               va="bottom", fontsize=9.5, color=MUTED, fontweight="bold")
    a.set_yticks(range(n))
    a.set_yticklabels([r[0] for r in rows][::-1])
    a.set_xlim(-110, 150)
    a.set_ylim(-0.7, n - 0.3)
    a.axvline(0, color="#BBBBBB", lw=0.8)
    a.set_xticks([-100, -50, 0, 50, 100])
    a.set_xticklabels(["−100%", "−50%", "0", "+50%", "+100%"])
    clean(a)
    panel(a, "a", "Thay đổi chính", "So với bản ngay trước đợt, đo trong cùng một lần. Xanh: tốt hơn")
    a.text(0, -0.16, "* Tắt bulkhead; bật thì ×2. Cột dài hơn 120% được cắt.", transform=a.transAxes,
           fontsize=8.5, color=MUTED)

    k = len(WORK)
    for i, (dot, vals) in enumerate(WORK.items()):
        left, y = 0, k - 1 - i
        for area, v in vals.items():
            if v:
                b.barh(y, v, left=left, color=AREA_COLORS[area], height=0.55, edgecolor="white", linewidth=2, zorder=2)
                b.text(left + v / 2, y, str(v), ha="center", va="center", color="white", fontsize=9.5,
                       fontweight="bold")
            left += v
        b.text(left + 0.25, y, str(left), va="center", fontsize=10.5, color=INK, fontweight="bold")
    b.set_yticks(range(k))
    b.set_yticklabels(list(WORK)[::-1])
    b.set_xlim(0, 9.5)
    b.set_xticks([])
    clean(b, None)
    panel(b, "b", "Việc đã làm", "Số thay đổi mỗi đợt, theo mảng")
    for j, (area, c) in enumerate(AREA_COLORS.items()):
        b.plot([0.02 + j * 0.25], [-0.08], "s", color=c, ms=8, transform=b.transAxes, clip_on=False)
        b.text(0.05 + j * 0.25, -0.08, area, transform=b.transAxes, va="center", fontsize=9.5)
    save(fig, "hinh-tong-quan")


# ---------------------------------------------------------------- hình 2: các lần đo
def hinh_cac_lan_do():
    cols = ["Bản gốc", "Đợt 1", "Đợt 2", "Hết đợt 2", "Đợt 3\nbản đầu", "Hết đợt 3", "Đợt 4\n4 tiến trình",
            "Đợt 4\n2 tiến trình"]
    sessions = [  # (lần, đợt, phần, cột có đo)
        ("Lần 1", "Đợt 1–2", "A, B, C", [0, 1, 2]),
        ("Lần 2", "Đợt 1–2", "C", [0, 3]),
        ("Lần 3", "Đợt 3", "A, C", [3, 4]),
        ("Lần 4", "Đợt 3", "A, C", [3, 4, 5]),
        ("Lần 5", "Đợt 4", "A, B, C", [0, 5, 6]),
        ("Lần 6", "Đợt 4", "B, C", [5, 6, 7]),
    ]
    fig, ax = plt.subplots(figsize=(11, 3.6))
    for i, (name, dot, parts, used) in enumerate(sessions):
        y = len(sessions) - 1 - i
        ax.plot([min(used), max(used)], [y, y], color=BLUE_LIGHT, lw=3, zorder=1, solid_capstyle="round")
        for c in used:
            ax.plot(c, y, "o", ms=11, color=GOLD if c == 0 else BLUE, zorder=3, mec="white", mew=2)
        ax.annotate(f"{dot} · phần {parts}", (1, y), xycoords=("axes fraction", "data"), xytext=(10, 0),
                    textcoords="offset points", va="center", fontsize=9.5, color=MUTED)
    ax.set_yticks(range(len(sessions)))
    ax.set_yticklabels([s[0] for s in sessions][::-1])
    ax.set_xticks(range(len(cols)))
    ax.set_xticklabels(cols, fontsize=9.5)
    ax.xaxis.tick_top()
    ax.set_xlim(-0.5, len(cols) - 0.5)
    ax.set_ylim(-0.6, len(sessions) - 0.4)
    clean(ax, "x")
    ax.annotate("Mỗi lần là 1 session Kaggle. Chỉ so các phiên bản trên cùng một hàng.", (0, 0),
                xycoords="axes fraction", xytext=(0, -18), textcoords="offset points", fontsize=9, color=MUTED)
    save(fig, "hinh-cac-lan-do")


# ---------------------------------------------------------------- hình 3: đối chiếu Phase 1
PHASE1 = {("login", 1): 2.50, ("login", 5): 10.86, ("login", 20): 11.34, ("list", 1): 9.49, ("list", 5): 47.17,
          ("list", 20): 188.60, ("debit", 1): 8.88, ("debit", 5): 44.52, ("debit", 20): 99.44}


def hinh_doi_chieu():
    fig, ax = plt.subplots(figsize=(8.5, 4.2))
    keys = list(PHASE1)
    for i, (w, v) in enumerate(keys):
        y = len(keys) - 1 - i
        ours = at(d12, "baseline", w, v, "rps")
        diff = (ours / PHASE1[(w, v)] - 1) * 100
        ax.plot([diff], [y], "o", color=BLUE, ms=8, zorder=3)
        ax.plot([0, diff], [y, y], color=BLUE_LIGHT, lw=2, zorder=2)
        ax.annotate(f"{vn(PHASE1[(w, v)], 2)} → {vn(ours, 2)} RPS", (1, y), xycoords=("axes fraction", "data"),
                    xytext=(10, 0), textcoords="offset points", va="center", fontsize=9.5, color=MUTED)
        ax.text(diff - 0.15, y + 0.28, pct(diff, 1), fontsize=9, color=BLUE, ha="center")
    ax.axvline(0, color=GOLD, lw=1.5)
    ax.axvspan(-3, 3, color="#F3EBDD", zorder=0)
    ax.set_yticks(range(len(keys)))
    ax.set_yticklabels([f"{WORKLOAD_VN[w]}, {v} VU" for w, v in keys][::-1])
    ax.set_xlim(-4, 4)
    ax.set_xticks([-3, -2, -1, 0, 1, 2, 3])
    ax.set_xticklabels(["−3%", "−2%", "−1%", "0", "+1%", "+2%", "+3%"])
    clean(ax)
    panel(ax, "", "Bản gốc đo lại so với số Phase 1", "RPS lệch so với nhóm trước. Vạch vàng: trùng khớp; nền: ±3%")
    save(fig, "hinh-doi-chieu-phase1")


# ---------------------------------------------------------------- hình 4: đợt 1, đăng nhập
def hinh_dang_nhap():
    fig, (a, b) = plt.subplots(1, 2, figsize=(11.5, 4), gridspec_kw={"wspace": 0.35})
    vus = [1, 5, 20, 50, 100]
    lines = [("baseline", "Bản gốc (12 vòng)", GOLD, "-"), ("improved-v2", "Đợt 2, bulkhead 2", BLUE, "-"),
             ("improved-no-bulkhead", "Đợt 2, tắt bulkhead", RED, "--")]
    for t, label, c, ls in lines:
        ys = [at(d12, t, "login", v, "success_rps") for v in vus]
        a.plot(range(len(vus)), ys, ls, color=c, lw=2.2, marker="o", ms=5, label=label)
        a.text(len(vus) - 0.9, ys[-1], vn(ys[-1]), color=c, va="center", fontsize=10, fontweight="bold")
    a.set_xticks(range(len(vus)))
    a.set_xticklabels([str(v) for v in vus])
    a.set_xlabel("Người dùng đồng thời (VU)", color=MUTED)
    a.set_ylim(0, 50)
    clean(a, "y")
    panel(a, "a", "Đăng nhập thành công mỗi giây", "Bulkhead đổi phần dư thành 503 để giữ CPU")
    a.legend(loc="upper left", fontsize=9.5)

    items = [("Bản gốc", at(d12, "baseline", "login", 1, "p95_ms"), GOLD),
             ("Đợt 1", at(d12, "improved", "login", 1, "p95_ms"), BLUE),
             ("Đợt 2", at(d12, "improved-v2", "login", 1, "p95_ms"), BLUE)]
    for i, (label, v, c) in enumerate(items):
        y = len(items) - 1 - i
        gradient_barh(b, y, v, color=c)
        b.text(v + 6, y, f"{vn(v, 0)} ms", va="center", fontsize=10.5, fontweight="bold", color=c)
    b.set_yticks(range(len(items)))
    b.set_yticklabels([x[0] for x in items][::-1])
    b.set_xlim(0, 400)
    b.set_ylim(-0.6, len(items) - 0.4)
    clean(b)
    panel(b, "b", "p95 khi 1 người đăng nhập", "bcrypt 12 → 10 vòng: −74%")
    save(fig, "hinh-dot-1-dang-nhap")


# ---------------------------------------------------------------- hình 5: đợt 1, đỉnh từng chức năng + CPU
def hinh_dot1_chuc_nang():
    wl = ["list", "transfer", "debit", "transfer_hot"]
    fig, (a, b) = plt.subplots(1, 2, figsize=(11.5, 3.6), gridspec_kw={"wspace": 0.55})
    for i, w in enumerate(wl):
        y = len(wl) - 1 - i
        vals = [peak(d12, t, w) for t in ("baseline", "improved", "improved-v2")]
        a.plot([min(vals), max(vals)], [y, y], color="#CCCCCC", lw=2, zorder=1)
        for v, c, m in zip(vals, (GOLD, "#86A1C8", BLUE), ("s", "o", "o")):
            a.plot(v, y, m, color=c, ms=8, zorder=3)
        a.text(max(vals) + 12, y, f"{vn(min(vals), 0)}–{vn(max(vals), 0)}", va="center", fontsize=9.5, color=MUTED)
    a.set_yticks(range(len(wl)))
    a.set_yticklabels([WORKLOAD_VN[w] for w in wl][::-1])
    a.set_xlim(0, 520)
    clean(a)
    panel(a, "a", "Đỉnh RPS không đổi", "Mức cao nhất trong 1–100 VU")
    legend_marks(a, [("s", GOLD, "Bản gốc"), ("o", "#86A1C8", "Đợt 1"), ("o", BLUE, "Đợt 2")], y=-0.2, step=0.28)

    for i, w in enumerate(wl):
        y = len(wl) - 1 - i
        cpu = at(d12, "improved-v2", w, 100, "api_cpu_avg_pct")
        gradient_barh(b, y, cpu, color=RED if cpu > 95 else BLUE)
        b.text(cpu + 4, y, f"{vn(cpu, 0)}%", va="center", fontsize=10.5, fontweight="bold",
               color=RED if cpu > 95 else BLUE)
    b.axvline(100, color=RED, lw=1, ls="--")
    b.text(104, -0.55, "1 lõi", color=RED, fontsize=9.5, va="center")
    b.set_ylim(-0.7, len(wl) - 0.4)
    b.set_yticks(range(len(wl)))
    b.set_yticklabels([WORKLOAD_VN[w] for w in wl][::-1])
    b.set_xlim(0, 400)
    b.set_xticks([0, 100, 200, 300, 400])
    clean(b)
    panel(b, "b", "CPU API ở 100 VU, đợt 2", "API 1 tiến trình: chặn ở 1 lõi dù máy có 4")
    save(fig, "hinh-dot-1-chuc-nang")


# ---------------------------------------------------------------- hình 6: đợt 1–2, toàn hệ thống
def hinh_dot1_toan_he_thong():
    ops = ["list_accounts", "account_detail", "list_transactions", "deposit", "withdraw", "transfer", "login",
           "register"]
    base = d12b[(d12b.target == "baseline")].set_index("operation").success_rps
    new = d12b[(d12b.target == "improved-v2") & (d12b.config == "bh2-q4")].set_index("operation").success_rps
    fig, (a, b) = plt.subplots(1, 2, figsize=(12, 4.4), gridspec_kw={"width_ratios": [1.35, 1], "wspace": 0.5})
    for i, op in enumerate(ops):
        y = len(ops) - 1 - i
        x0, x1 = base[op], new[op]
        a.plot([x0, x1], [y, y], color="#CCCCCC", lw=2, zorder=1)
        a.plot(x0, y, "s", color=GOLD, ms=8, zorder=3)
        a.plot(x1, y, "o", color=BLUE, ms=8, zorder=3)
        a.text(max(x0, x1) * 1.18, y, pct((x1 / x0 - 1) * 100), va="center", fontsize=9.5, color=BLUE,
               fontweight="bold")
    a.set_yticks(range(len(ops)))
    a.set_yticklabels([OP_VN[o] for o in ops][::-1])
    a.set_xscale("log")
    a.set_xlim(0.5, 300)
    a.set_xticks([1, 10, 100])
    a.set_xticklabels(["1", "10", "100"])
    clean(a)
    panel(a, "a", "Từng chức năng khi chạy cùng lúc", "Request thành công/giây, thang log, 72 VU")
    legend_marks(a, [("s", GOLD, "Bản gốc"), ("o", BLUE, "Đợt 2, bulkhead 2 + hàng đợi 4")], y=-0.14, step=0.3)

    cfgs = [("Bản gốc", "baseline", "default", GOLD), ("Tắt bulkhead", "improved-v2", "bh0-q0", RED),
            ("Bulkhead 2, hàng đợi 0", "improved-v2", "bh2-q0", "#86A1C8"),
            ("Bulkhead 2, hàng đợi 4", "improved-v2", "bh2-q4", BLUE)]
    for i, (label, t, c, color) in enumerate(cfgs):
        y = len(cfgs) - 1 - i
        rows = d12b[(d12b.target == t) & (d12b.config == c)]
        tot, cpu = rows.success_rps.sum(), rows.api_cpu_avg_pct.iloc[0]
        gradient_barh(b, y, tot, color=color)
        b.text(tot + 5, y, f"{vn(tot)}", va="center", fontsize=10.5, fontweight="bold", color=color)
        b.annotate(f"CPU {vn(cpu, 0)}%", (1, y), xycoords=("axes fraction", "data"), xytext=(6, 0),
                   textcoords="offset points", va="center", fontsize=9.5, color=MUTED)
    b.set_yticks(range(len(cfgs)))
    b.set_yticklabels([c[0] for c in cfgs][::-1])
    b.set_xlim(0, 290)
    b.set_ylim(-0.6, len(cfgs) - 0.4)
    clean(b)
    panel(b, "b", "Tổng thành công/giây", "Bulkhead giữ CPU cho các chức năng khác")
    save(fig, "hinh-dot-1-toan-he-thong")


# ---------------------------------------------------------------- hình 7: pool 10/15
def hinh_pool():
    fig, axes = plt.subplots(1, 2, figsize=(11.5, 3.6), gridspec_kw={"wspace": 0.3})
    vus = [1, 5, 20, 50, 100]
    for ax, w, letter in zip(axes, ("transfer", "transfer_hot"), "ab"):
        for t, label, c, ls in (("baseline", "Bản gốc", GOLD, "-"), ("current-pool10", "Pool 10", "#86A1C8", "--"),
                                ("current-pool15", "Pool 15", BLUE, "-")):
            ys = [at(pool, t, w, v, "p95_ms") for v in vus]
            ax.plot(range(len(vus)), ys, ls, color=c, lw=2.2, marker="o", ms=5, label=label)
        ax.set_yscale("log")
        log_axis(ax, [10, 30, 100, 300, 1000, 3000], "y")
        ax.set_xticks(range(len(vus)))
        ax.set_xticklabels([str(v) for v in vus])
        ax.set_xlabel("VU", color=MUTED)
        clean(ax, "y")
        panel(ax, letter, f"{WORKLOAD_VN[w]}: p95 (ms, log)")
    axes[0].legend(loc="upper left", fontsize=9.5)
    save(fig, "hinh-pool-10-15")


# ---------------------------------------------------------------- hình 8: đợt 3
def hinh_dot3():
    vers = [("before", "Hết đợt 2", GOLD), ("audit-v1", "Đợt 3 bản đầu", RED), ("audit-cte", "Hết đợt 3 (1 câu SQL)", BLUE)]
    fig, (a, b) = plt.subplots(1, 2, figsize=(11.5, 3.9), gridspec_kw={"wspace": 0.4, "width_ratios": [1.1, 1]})
    for gi, w in enumerate(("debit", "transfer")):
        for vi, (t, label, c) in enumerate(vers):
            y = (1 - gi) * 4 + (2 - vi)
            v = peak(cte, t, w)
            gradient_barh(a, y, v, height=0.75, color=c)
            base = peak(cte, "before", w)
            txt = vn(v) if t == "before" else f"{vn(v)}  ({pct((v / base - 1) * 100)})"
            a.text(v + 4, y, txt, va="center", fontsize=9.5, color=c, fontweight="bold")
    a.set_yticks([5, 1])
    a.set_yticklabels([WORKLOAD_VN["debit"], WORKLOAD_VN["transfer"]])
    a.set_xlim(0, 360)
    a.set_ylim(-0.7, 7)
    clean(a)
    panel(a, "a", "Đỉnh RPS", "Ghi nhật ký bằng câu riêng mất 8–11%; gộp 1 câu vượt bản trước")
    legend_marks(a, [("s", c, l) for _, l, c in vers], y=-0.16, step=0.3)

    vus = [1, 5, 20, 50, 100]
    for t, label, c in vers:
        ys = [at(cte, t, "debit", v, "p95_ms") for v in vus]
        b.plot(range(len(vus)), ys, color=c, lw=2.2, marker="o", ms=5, label=label)
    b.set_yscale("log")
    log_axis(b, [10, 30, 100, 300, 1000], "y")
    b.set_xticks(range(len(vus)))
    b.set_xticklabels([str(v) for v in vus])
    b.set_xlabel("VU", color=MUTED)
    clean(b, "y")
    panel(b, "b", "Rút cùng 1 tài khoản: p95 (ms, log)", "Khoá giữ ngắn hơn → hàng chờ ngắn hơn")
    save(fig, "hinh-dot-3")


# ---------------------------------------------------------------- hình 9: đợt 4, từng chức năng
def hinh_dot4_chuc_nang():
    wl = ["list", "transfer", "login", "transfer_hot", "debit"]
    fig, axes = plt.subplots(1, 3, figsize=(15, 3.9), gridspec_kw={"wspace": 0.75})
    a, b, c = axes
    for i, w in enumerate(wl):
        y = len(wl) - 1 - i
        x0, x1 = peak(d4, "round3", w), peak(d4, "round4", w)
        a.plot([x0, x1], [y, y], color="#CCCCCC", lw=2, zorder=1)
        a.plot(x0, y, "s", color=GOLD, ms=8, zorder=3)
        a.plot(x1, y, "o", color=BLUE, ms=8, zorder=3)
        a.text(max(x0, x1) * 1.2, y, pct((x1 / x0 - 1) * 100), va="center", fontsize=10, color=BLUE, fontweight="bold")
    a.set_yticks(range(len(wl)))
    a.set_yticklabels([WORKLOAD_VN[w] for w in wl][::-1])
    a.set_xscale("log")
    a.set_xlim(10, 1500)
    a.set_xticks([10, 100, 1000])
    a.set_xticklabels(["10", "100", "1.000"])
    clean(a)
    panel(a, "a", "Đỉnh thành công/giây", "Thang log")
    legend_marks(a, [("s", GOLD, "Hết đợt 3, 1 tiến trình"), ("o", BLUE, "Đợt 4, 4 tiến trình")], y=-0.17, step=0.55)

    wl2 = ["list", "transfer", "transfer_hot", "debit"]
    for i, w in enumerate(wl2):
        y = len(wl2) - 1 - i
        x0, x1 = at(d4, "round3", w, 50, "p95_ms"), at(d4, "round4", w, 50, "p95_ms")
        color = BLUE if x1 < x0 else RED
        b.plot([x0, x1], [y, y], color="#CCCCCC", lw=2, zorder=1)
        b.plot(x0, y, "s", color=GOLD, ms=8, zorder=3)
        b.plot(x1, y, "o", color=color, ms=8, zorder=3)
        ratio = x1 / x0
        b.text(max(x0, x1) * 1.25, y, f"×{vn(ratio, 1)}", va="center", fontsize=10, color=color, fontweight="bold")
    b.set_yticks(range(len(wl2)))
    b.set_yticklabels([WORKLOAD_VN[w] for w in wl2][::-1])
    b.set_xscale("log")
    b.set_xlim(8, 3000)
    b.set_xticks([10, 100, 1000])
    b.set_xticklabels(["10", "100", "1.000"])
    clean(b)
    panel(b, "b", "p95 ở 50 VU (ms)", "Tranh khoá 1 dòng: đuôi dài ra")

    for i, w in enumerate(wl2):
        y = len(wl2) - 1 - i
        v0, v1 = at(d4, "round3", w, 100, "api_cpu_avg_pct"), at(d4, "round4", w, 100, "api_cpu_avg_pct")
        c.barh(y + 0.17, v0, height=0.32, color=GOLD, zorder=2)
        gradient_barh(c, y - 0.17, v1, height=0.32, color=BLUE)
        c.text(v1 + 6, y - 0.17, f"{vn(v1, 0)}%", va="center", fontsize=9.5, color=BLUE, fontweight="bold")
        c.text(v0 + 6, y + 0.17, f"{vn(v0, 0)}%", va="center", fontsize=9.5, color=GOLD)
    c.axvline(100, color=RED, lw=1, ls="--")
    c.set_yticks(range(len(wl2)))
    c.set_yticklabels([WORKLOAD_VN[w] for w in wl2][::-1])
    c.set_xlim(0, 300)
    c.set_ylim(-0.6, len(wl2) - 0.4)
    clean(c)
    panel(c, "c", "CPU API ở 100 VU", "Vạch đỏ: 1 lõi")
    save(fig, "hinh-dot-4-chuc-nang")


# ---------------------------------------------------------------- hình 10: đợt 4, toàn hệ thống
def hinh_dot4_toan_he_thong():
    cfgs = [("Hết đợt 3", "round3", "bh1-q2", 1), ("Hết đợt 3", "round3", "bh2-q4", 2),
            ("Đợt 4", "round4", "bh1-q2", 4), ("Đợt 4", "round4", "bh2-q4", 8)]
    money = ["deposit", "withdraw", "transfer"]
    reads = ["list_accounts", "account_detail", "list_transactions"]
    fig, (a, b) = plt.subplots(1, 2, figsize=(12, 4.1), gridspec_kw={"wspace": 0.35})
    groups = [("Nạp + rút + chuyển", money), ("Đọc (3 loại)", reads), ("Đăng nhập + đăng ký", ["login", "register"])]
    width = 0.19
    colors = [GOLD, "#D9BE8E", "#86A1C8", BLUE]
    for gi, (gname, opsl) in enumerate(groups):
        for ci, (label, t, c, n) in enumerate(cfgs):
            rows = d4b[(d4b.target == t) & (d4b.config == c) & (d4b.operation.isin(opsl))]
            v = rows.success_rps.sum()
            x = gi + (ci - 1.5) * width * 1.12
            a.bar(x, v, width=width, color=colors[ci], zorder=2)
            a.text(x, v + 3, vn(v, 0), ha="center", fontsize=8.5, color=MUTED)
    a.set_xticks(range(len(groups)))
    a.set_xticklabels([g[0] for g in groups])
    clean(a, "y")
    panel(a, "a", "Thành công/giây theo nhóm chức năng", "72 VU, 10 chức năng cùng lúc")
    labels = [f"{l}, {n} bcrypt" for l, _, _, n in cfgs]
    legend_marks(a, [("s", col, lab) for lab, col in zip(labels, colors)], y=-0.12, ncol=2)

    xs, ys = [], []
    for label, t, c, n in cfgs:
        rows = d4b[(d4b.target == t) & (d4b.config == c) & (d4b.operation.isin(money))]
        v = rows.success_rps.sum()
        cpu = rows.api_cpu_avg_pct.iloc[0]
        color = GOLD if t == "round3" else BLUE
        b.plot(n, v, "o" if t == "round4" else "s", color=color, ms=10, zorder=3)
        b.annotate(f"{label}\nCPU API {vn(cpu, 0)}%", (n, v), xytext=(10, 4), textcoords="offset points",
                   fontsize=9, color=MUTED)
        xs.append(n)
        ys.append(v)
    b.plot(xs, ys, color="#CCCCCC", lw=1.5, zorder=1)
    b.set_xscale("log", base=2)
    b.set_xticks([1, 2, 4, 8])
    b.set_xticklabels(["1", "2", "4", "8"])
    b.set_xlim(0.8, 14)
    b.set_ylim(0, 60)
    b.set_xlabel("Số phép bcrypt chạy cùng lúc (tổng cả cụm)", color=MUTED)
    clean(b, "y")
    panel(b, "b", "Nạp + rút + chuyển/giây", "Càng nhiều bcrypt cùng lúc, tiền càng chậm")
    save(fig, "hinh-dot-4-toan-he-thong")


# ---------------------------------------------------------------- hình 11: đợt 4, chọn số tiến trình
def hinh_so_tien_trinh():
    if w4 is None or w4b is None:
        print("skip hinh-so-tien-trinh: chưa có ket-qua/dot-4-so-tien-trinh")
        return
    targets = [("round3", "1 tiến trình (hết đợt 3)", GOLD), ("w2", "2 tiến trình", BLUE),
               ("w4", "4 tiến trình", "#86A1C8"), ("w4-pool4", "4 tiến trình, pool 4", RED)]
    fig, axes = plt.subplots(1, 3, figsize=(15.5, 4.2), gridspec_kw={"wspace": 0.42, "width_ratios": [1.15, 0.9, 1.15]})
    a, b, c = axes
    width = 0.2

    # a: từng chức năng ở 100 VU
    wl = ["list", "transfer", "debit"]
    for j, (t, label, col) in enumerate(targets):
        xs = [k + (j - 1.5) * width for k in range(len(wl))]
        vals = [at(w4, t, w, 100, "success_rps") for w in wl]
        a.bar(xs, vals, width=width * 0.92, color=col, zorder=2)
        for x, v in zip(xs, vals):
            a.text(x, v + 8, vn(v, 0), ha="center", fontsize=8, color=MUTED)
    a.set_xticks(range(len(wl)))
    a.set_xticklabels(["Xem\ndanh sách", "Chuyển tiền\n10 cặp", "Rút cùng\n1 tài khoản"])
    clean(a, "y")
    panel(a, "a", "Từng chức năng, 100 VU", "Thành công/giây. 2 tiến trình đã gần bằng 4")

    # b: đuôi khi tranh khoá 1 dòng
    vus = [50, 100]
    for j, (t, label, col) in enumerate(targets):
        xs = [k + (j - 1.5) * width for k in range(len(vus))]
        vals = [at(w4, t, "debit", v, "p95_ms") for v in vus]
        b.bar(xs, vals, width=width * 0.92, color=col, zorder=2)
        for x, v in zip(xs, vals):
            b.text(x, v + 20, vn(v, 0), ha="center", fontsize=8, color=MUTED)
    b.set_xticks(range(len(vus)))
    b.set_xticklabels([f"{v} VU" for v in vus])
    from matplotlib.ticker import FuncFormatter
    b.yaxis.set_major_formatter(FuncFormatter(lambda v, _: vn(v, 0)))
    clean(b, "y")
    panel(b, "b", "Rút cùng 1 tài khoản: p95 (ms)", "Nhiều kết nối cùng chờ khoá: đuôi dài ra")

    # c: toàn hệ thống
    groups = [("Nạp, rút,\nchuyển", ["deposit", "withdraw", "transfer"]),
              ("Đọc\n(3 loại)", ["list_accounts", "account_detail", "list_transactions"]),
              ("Đăng nhập,\nđăng ký", ["login", "register"])]
    for j, (t, label, col) in enumerate(targets):
        xs = [k + (j - 1.5) * width for k in range(len(groups))]
        vals = [w4b[(w4b.target == t) & (w4b.operation.isin(ops))].success_rps.sum() for _, ops in groups]
        c.bar(xs, vals, width=width * 0.92, color=col, zorder=2)
        for x, v in zip(xs, vals):
            c.text(x, v + 3, vn(v, 0), ha="center", fontsize=8, color=MUTED)
    c.set_xticks(range(len(groups)))
    c.set_xticklabels([g[0] for g in groups])
    clean(c, "y")
    panel(c, "c", "Toàn hệ thống cùng lúc", "Thành công/giây, 72 VU, 1 phép bcrypt mỗi tiến trình")
    legend_marks(a, [("s", col, label) for _, label, col in targets], y=-0.2)
    save(fig, "hinh-dot-4-so-tien-trinh")


# ---------------------------------------------------------------- hình 12: kiểm thử
TESTS = {"Bản gốc": (172, 46, 6), "Đợt 1": (178, 46, 8), "Đợt 2": (202, 47, 11), "Đợt 3": (232, 55, 14),
         "Đợt 4": (245, 61, 15)}


def hinh_kiem_thu():
    fig, axes = plt.subplots(1, 3, figsize=(12, 3.2), gridspec_kw={"wspace": 0.35})
    names = ["Unit", "Integration", "E2E HTTP"]
    for k, (ax, name) in enumerate(zip(axes, names)):
        vals = [v[k] for v in TESTS.values()]
        for i, v in enumerate(vals):
            gradient_barv(ax, i, v, color=GOLD if i == 0 else BLUE)
            ax.text(i, v * 1.02, str(v), ha="center", va="bottom", fontsize=9.5, fontweight="bold",
                    color=GOLD if i == 0 else BLUE)
        ax.set_xticks(range(len(vals)))
        ax.set_xticklabels(list(TESTS), fontsize=9)
        ax.set_ylim(0, max(vals) * 1.18)
        ax.set_xlim(-0.6, len(vals) - 0.4)
        ax.set_yticks([])
        clean(ax, None)
        panel(ax, "abc"[k], name)
    axes[1].annotate("Bản gốc: 45/46 qua", (0, 46), xytext=(0, 18), textcoords="offset points", ha="center",
                     fontsize=8.5, color=RED)
    save(fig, "hinh-kiem-thu")


# ---------------------------------------------------------------- hình 13: phân trang con trỏ
def sql_ms(text):
    """Thời gian chạy câu lấy trang trong explain.txt: {(kiểu, độ sâu): ms}. Bỏ câu COUNT và câu tìm con trỏ."""
    out = {}
    for block in text.split("===== ")[1:]:
        kind, depth = block.split("\n", 1)[0].split(" depth=")
        if "COUNT(*)" in block or "LIMIT '1' OFFSET" in block:
            continue
        out[(kind, int(depth))] = float(block.split("Execution Time: ")[1].split(" ms")[0])
    return out


def hinh_phan_trang():
    folder = DATA / "dot-4-phan-trang"
    df = pd.read_csv(folder / "summary.csv")
    sql = sql_ms((folder / "explain.txt").read_text(encoding="utf-8"))
    depths = [20, 10000, 50000, 99960]
    xs = range(len(depths))
    fig, (a, b, c) = plt.subplots(1, 3, figsize=(15, 4), gridspec_kw={"wspace": 0.3})

    def series(variant, col):
        return [df[(df.vus == 20) & (df.depth == d) & (df.variant == variant)][col].iloc[0] for d in depths]

    for ax, col in ((a, "rps"), (b, "p95_ms")):
        for variant, label, color, ls in (("truoc-offset", "Trước: ?page=N", GOLD, "-"),
                                          ("sau-cursor", "Sau: con trỏ", BLUE, "-")):
            ys = series(variant, col)
            ax.plot(xs, ys, ls, color=color, lw=2.2, marker="o", ms=5, label=label)
            for x, v in zip(xs, ys):
                ax.annotate(vn(v, 0), (x, v), xytext=(0, 7 if (color == BLUE) == (col == "rps") else -14),
                            textcoords="offset points", ha="center", fontsize=8.5, color=color)
    a.set_ylim(-12, 215)
    b.set_yscale("log")
    b.set_ylim(6, 4000)
    log_axis(b, [10, 30, 100, 300, 1000, 3000], "y")

    for key, label, color, ls in (("sau-cursor", "Con trỏ hiện tại (Prisma)", BLUE, "-"),
                                  ("tham-chieu-row-compare", "Tham chiếu: (created_at, id) <", GREY, "--")):
        ys = [sql[(key, d)] for d in depths]
        c.plot(xs, ys, ls, color=color, lw=2.2, marker="o", ms=5, label=label)
        for x, v in zip(xs, ys):
            off = (12, -12) if key == "sau-cursor" and x == 0 else (0, 8)
            c.annotate(vn(v, 2 if v < 1 else 1), (x, v), xytext=off, textcoords="offset points", ha="center",
                       fontsize=8.5, color=color)
    c.set_yscale("log")
    c.set_ylim(0.05, 100)
    from matplotlib.ticker import FixedLocator, FuncFormatter, NullLocator
    c.yaxis.set_major_locator(FixedLocator([0.1, 1, 10, 100]))
    c.yaxis.set_major_formatter(FuncFormatter(lambda v, _: vn(v, 1 if v < 1 else 0)))
    c.yaxis.set_minor_locator(NullLocator())

    titles = (("a", "Request/giây, 20 VU", "Cao là tốt"), ("b", "p95 (ms, log), 20 VU", "Thấp là tốt"),
              ("c", "1 câu SQL lấy trang (ms, log)", "EXPLAIN ANALYZE; nét đứt chưa có trong code"))
    for ax, (letter, title, subtitle) in zip((a, b, c), titles):
        ax.set_xticks(xs)
        ax.set_xticklabels([vn(d, 0) for d in depths])
        ax.set_xlabel("Số dòng đứng trước trang", color=MUTED)
        ax.set_xlim(-0.3, len(depths) - 0.7)
        clean(ax, "y")
        panel(ax, letter, title, subtitle)
        ax.legend(loc="upper left", bbox_to_anchor=(0, -0.17), ncol=1 if ax is c else 2, fontsize=9, borderaxespad=0)
    save(fig, "hinh-phan-trang")


if __name__ == "__main__":
    hinh_tong_quan()
    hinh_cac_lan_do()
    hinh_doi_chieu()
    hinh_dang_nhap()
    hinh_dot1_chuc_nang()
    hinh_dot1_toan_he_thong()
    hinh_pool()
    hinh_dot3()
    hinh_dot4_chuc_nang()
    hinh_dot4_toan_he_thong()
    hinh_so_tien_trinh()
    hinh_kiem_thu()
    hinh_phan_trang()
