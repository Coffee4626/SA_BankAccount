"""Vẽ biểu đồ từ kết quả notebook improvement-load-test.ipynb.

Cách chạy:
    python docs-improvement/scripts/ve_bieu_do.py <thư mục kết quả đã giải nén> docs-improvement/images

Cần: pandas, matplotlib.
Thư mục kết quả phải có summary-per-service.csv và summary-all-services.csv.
"""
import sys
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import pandas as pd

RESULT = Path(sys.argv[1])
OUT = Path(sys.argv[2])
OUT.mkdir(parents=True, exist_ok=True)

# Bảng màu đã kiểm tra mù màu (dataviz validator, light). Mỗi phiên bản luôn giữ một màu
# và một kiểu điểm, để không phụ thuộc màu sắc.
STYLE = {
    "baseline": {"color": "#257de0", "marker": "o", "label": "Bản gốc (c347c92)"},
    "improved": {"color": "#f47230", "marker": "s", "label": "Đợt 1 (tốc độ, chịu tải)"},
    "improved-v2": {"color": "#ee7fac", "marker": "D", "label": "Đợt 2 (bảo mật + idempotency)"},
    "improved-no-bulkhead": {"color": "#00b894", "marker": "^", "label": "Đợt 2, tắt bulkhead"},
    "phase1": {"color": "#8a8a8a", "marker": "x", "label": "Phase 1 (nhóm trước đo)"},
}
CONFIG_STYLE = {
    ("baseline", "default"): ("#257de0", "Bản gốc"),
    ("improved", "bh2-q0"): ("#f47230", "Đợt 1, bulkhead 2, không hàng đợi"),
    ("improved-v2", "bh2-q0"): ("#ee7fac", "Đợt 2, bulkhead 2, không hàng đợi"),
    ("improved-v2", "bh0-q0"): ("#00b894", "Đợt 2, tắt bulkhead"),
    ("improved-v2", "bh2-q4"): ("#f2a600", "Đợt 2, bulkhead 2 + hàng đợi 4 (mặc định mới)"),
}
TEXT, GRID = "#191919", "#e6e6e6"
WORKLOAD_TITLE = {
    "login": "Đăng nhập (login)",
    "list": "Xem danh sách tài khoản (list)",
    "debit": "Rút tiền, cùng 1 tài khoản (debit)",
    "transfer": "Chuyển tiền, 10 cặp riêng (transfer)",
    "transfer_hot": "Chuyển tiền vào 1 tài khoản (transfer_hot)",
}
# Số Phase 1 của nhóm trước (docs/performance/phase1-load-test.md), chỉ để đối chiếu.
PHASE1 = pd.DataFrame([
    ("login", 1, 2.50, 309.99), ("login", 5, 10.86, 388.96), ("login", 20, 11.34, 1736.08),
    ("list", 1, 9.49, 4.37), ("list", 5, 47.17, 6.19), ("list", 20, 188.60, 7.40),
    ("debit", 1, 8.88, 13.12), ("debit", 5, 44.52, 13.25), ("debit", 20, 99.44, 324.30),
], columns=["workload", "vus", "rps", "p95_ms"])

plt.rcParams.update({
    "font.size": 10, "axes.edgecolor": "#b3b3b3", "axes.labelcolor": TEXT, "xtick.color": "#666666",
    "ytick.color": "#666666", "axes.spines.top": False, "axes.spines.right": False,
    "axes.grid": True, "grid.color": GRID, "grid.linewidth": 0.8, "axes.axisbelow": True,
})

per = pd.read_csv(RESULT / "summary-per-service.csv")
workloads = [w for w in WORKLOAD_TITLE if w in set(per["workload"])]


def small_multiples(metric, ylabel, filename, title, log=False, with_phase1=False):
    fig, axes = plt.subplots(1, len(workloads), figsize=(4.0 * len(workloads), 3.6), squeeze=False)
    for ax, workload in zip(axes[0], workloads):
        data = per[per["workload"] == workload]
        for target, style in STYLE.items():
            if target == "phase1":
                continue
            rows = data[data["target"] == target].sort_values("vus")
            if rows.empty:
                continue
            ax.plot(rows["vus"], rows[metric], color=style["color"], marker=style["marker"],
                    linewidth=2, markersize=7, label=style["label"])
        if with_phase1:
            ref = PHASE1[PHASE1["workload"] == workload]
            if not ref.empty:
                col = "rps" if metric in ("rps", "success_rps") else "p95_ms"
                ax.plot(ref["vus"], ref[col], color=STYLE["phase1"]["color"], marker="x", linestyle="--",
                        linewidth=1.5, markersize=8, label=STYLE["phase1"]["label"])
        ax.set_title(WORKLOAD_TITLE[workload], fontsize=10, color=TEXT)
        ax.set_xlabel("Số VU")
        ax.set_xscale("log")
        ax.set_xticks(sorted(per["vus"].unique()))
        ax.get_xaxis().set_major_formatter(matplotlib.ticker.ScalarFormatter())
        ax.minorticks_off()
        if log:
            ax.set_yscale("log")
        ax.set_ylim(bottom=0 if not log else None)
    axes[0][0].set_ylabel(ylabel)
    handles, labels = [], []
    for ax in axes[0]:
        for h, l in zip(*ax.get_legend_handles_labels()):
            if l not in labels:
                handles.append(h)
                labels.append(l)
    fig.legend(handles, labels, loc="upper center", ncol=len(labels), frameon=False, bbox_to_anchor=(0.5, 1.02))
    fig.suptitle(title, y=1.10, fontsize=12, color=TEXT)
    fig.tight_layout()
    fig.savefig(OUT / filename, dpi=150, bbox_inches="tight", facecolor="white")
    plt.close(fig)


small_multiples("success_rps", "Request thành công / giây", "ket-qua-rps-theo-vu.png",
                "Số request thành công mỗi giây khi tăng số người dùng (cao = tốt)")
small_multiples("p95_ms", "p95 (ms, thang log)", "ket-qua-p95-theo-vu.png",
                "Thời gian trả lời p95 khi tăng số người dùng (thấp = tốt)", log=True)
small_multiples("api_cpu_avg_pct", "CPU API (%), 100% = 1 lõi", "ket-qua-cpu-theo-vu.png",
                "CPU tiến trình API khi tăng số người dùng")

# Đối chiếu bản gốc nhóm mình đo lại với số Phase 1 (chỉ các ô Phase 1 có).
check = per[(per["target"] == "baseline") & per["workload"].isin(["login", "list", "debit"]) & per["vus"].isin([1, 5, 20])]
if not check.empty:
    fig, axes = plt.subplots(1, 3, figsize=(12, 3.4))
    for ax, workload in zip(axes, ["login", "list", "debit"]):
        ours = check[check["workload"] == workload].sort_values("vus")
        ref = PHASE1[PHASE1["workload"] == workload]
        x = range(len(ref))
        ax.bar([i - 0.2 for i in x], ref["rps"], width=0.38, color=STYLE["phase1"]["color"], label="Phase 1 (nhóm trước)")
        ax.bar([i + 0.2 for i in x], ours["rps"], width=0.38, color=STYLE["baseline"]["color"], label="Bản gốc, nhóm mình đo lại")
        ax.set_xticks(list(x), [f"{v} VU" for v in ref["vus"]])
        ax.set_title(WORKLOAD_TITLE[workload], fontsize=10, color=TEXT)
    axes[0].set_ylabel("RPS")
    h, l = axes[0].get_legend_handles_labels()
    fig.legend(h, l, loc="upper center", ncol=2, frameon=False, bbox_to_anchor=(0.5, 1.04))
    fig.suptitle("Kiểm tra setting: bản gốc đo lại có ra cùng cỡ số với Phase 1 không", y=1.12, fontsize=12, color=TEXT)
    fig.tight_layout()
    fig.savefig(OUT / "ket-qua-doi-chieu-phase1.png", dpi=150, bbox_inches="tight", facecolor="white")
    plt.close(fig)

# Phần B: toàn hệ thống cùng lúc.
all_path = RESULT / "summary-all-services.csv"
if all_path.exists():
    allsum = pd.read_csv(all_path)
    order = ["login", "register", "list_accounts", "account_detail", "list_transactions",
             "deposit", "withdraw", "transfer", "open_account", "close_account"]
    ops = [o for o in order if o in set(allsum["operation"])]
    configs = [k for k in CONFIG_STYLE if not allsum[(allsum["target"] == k[0]) & (allsum["config"] == k[1])].empty]
    fig, ax = plt.subplots(figsize=(12, 4))
    width = 0.8 / max(len(configs), 1)
    for i, key in enumerate(configs):
        color, label = CONFIG_STYLE[key]
        rows = allsum[(allsum["target"] == key[0]) & (allsum["config"] == key[1])].set_index("operation").reindex(ops)
        ax.bar([j + (i - (len(configs) - 1) / 2) * width for j in range(len(ops))], rows["success_rps"],
               width=width * 0.92, color=color, label=label)
    ax.set_xticks(range(len(ops)), ops, rotation=20)
    ax.set_ylabel("Request thành công / giây")
    ax.legend(frameon=False, ncol=3, loc="upper center", bbox_to_anchor=(0.5, 1.22))
    ax.set_title("Toàn hệ thống cùng lúc (72 VU): request thành công mỗi giây theo chức năng", pad=48, fontsize=12, color=TEXT)
    fig.tight_layout()
    fig.savefig(OUT / "ket-qua-toan-he-thong.png", dpi=150, bbox_inches="tight", facecolor="white")
    plt.close(fig)

print("Đã vẽ vào", OUT)
