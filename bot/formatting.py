from __future__ import annotations

import html
import re
from typing import Any

from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup, WebAppInfo


def sanitize_url(raw: str | None) -> str:
    if not raw:
        return ""
    cleaned = html.unescape(html.unescape(str(raw))).strip()
    cleaned = re.sub(r"[),.;'\"]+$", "", cleaned).strip()
    cleaned = re.sub(r"^http://", "https://", cleaned, flags=re.IGNORECASE)
    if not re.match(r"^https?://[^\s<>\"']+", cleaned, flags=re.IGNORECASE):
        return ""
    return cleaned


def clean_md_text(val: Any) -> str:
    s = "" if val is None else str(val)
    s = html.unescape(s)
    s = s.replace("\r\n", " ").replace("\n", " ").replace("\r", " ")
    s = s.replace("|", "/")
    s = s.replace("—", "-").replace("–", "-")
    s = re.sub(r"\s+", " ", s).strip()
    return s


def clean_link_label(val: Any) -> str:
    return clean_md_text(val).replace("[", "(").replace("]", ")")


def format_rub(amount: Any) -> str:
    if amount is None:
        return "не указан"
    try:
        n = int(round(float(amount)))
    except (TypeError, ValueError):
        return "не указан"
    return f"{n:,}".replace(",", " ") + " ₽"


def format_loc(ev: dict[str, Any]) -> str:
    fmt_map = {
        "online": "Онлайн",
        "offline": "Офлайн",
        "hybrid": "Гибрид",
    }
    fmt_label = fmt_map.get(str(ev.get("format") or ""), "Формат уточняется")
    cities = ev.get("cities") or []
    if cities:
        return f"{fmt_label}, {clean_md_text(', '.join(str(c) for c in cities[:2]))}"
    return fmt_label


def format_ai_policy(policy: str | None) -> str:
    if policy == "encouraged":
        return "AI-трек"
    if policy == "allowed":
        return "ИИ разрешён"
    if policy == "restricted":
        return "ИИ ограничен"
    return "ИИ не указано"


def _truncate(text: str, max_len: int) -> str:
    s = clean_md_text(text)
    if len(s) <= max_len:
        return s
    return s[: max(0, max_len - 1)].rstrip() + "…"


def format_start_md() -> str:
    return "\n".join(
        [
            "# Hacko",
            "",
            "Личный радар российских хакатонов, ML-конкурсов, IT-чемпионатов и CTF. Собирает актуальные события и считает совпадение под твой профиль.",
            "",
            "---",
            "",
            "### Команды",
            "",
            "- /digest: свежая подборка под профиль",
            "- /smoke: проверка источников и LLM",
            "- /admin: состояние базы, лимиты и сбор",
            "- /help: короткая справка",
        ]
    )


def build_start_keyboard(mini_app_url: str) -> InlineKeyboardMarkup:
    rows: list[list[InlineKeyboardButton]] = []
    if mini_app_url:
        rows.append(
            [
                InlineKeyboardButton(
                    text="Открыть Hacko",
                    web_app=WebAppInfo(url=mini_app_url),
                    style="primary",
                )
            ]
        )
    rows.append(
        [
            InlineKeyboardButton(
                text="Дайджест",
                callback_data="user:digest",
            ),
            InlineKeyboardButton(
                text="Система",
                callback_data="admin:open",
            ),
        ]
    )
    return InlineKeyboardMarkup(inline_keyboard=rows)


def format_help_md() -> str:
    return "\n".join(
        [
            "# Справка",
            "",
            "- /start: меню и кнопка открытия приложения",
            "- /digest: топ-5 активных хакатонов под твой профиль",
            "- /smoke: проверка источников и OpenRouter",
            "- /admin: статус базы, кредиты и ручной сбор",
        ]
    )


def format_digest_md(items: list[dict[str, Any]]) -> str:
    if not items:
        return "\n".join(
            [
                "# Топ совпадений",
                "",
                "Пока нет новых активных хакатонов под твои критерии.",
            ]
        )

    parts = [
        "# Топ совпадений",
        "",
        f"Подобрано: `{len(items)}`, отсортировано по твоему профилю.",
    ]

    for idx, item in enumerate(items):
        ev = item.get("event") or {}
        score = item.get("score") or {}
        total = score.get("total")
        num = f"{idx + 1:02d}"
        safe_url = sanitize_url(ev.get("url"))
        title = clean_link_label(ev.get("title") or "Без названия")
        heading = f"### {num}. [{title}]({safe_url})" if safe_url else f"### {num}. {title}"

        prize = (
            f"{format_rub(ev.get('prizePoolRub'))}{' (кэш)' if ev.get('hasCashPrize') else ''}"
            if ev.get("prizePoolRub") is not None
            else (clean_md_text(ev.get("prizeText")) if ev.get("prizeText") else "не указан")
        )
        deadline = clean_md_text(ev.get("registrationDeadline") or "уточняется")
        loc = format_loc(ev)
        ai_label = format_ai_policy(ev.get("aiPolicy"))
        score_part = f"`{int(total)}%` · " if isinstance(total, (int, float)) else ""

        parts.extend(
            [
                "",
                "---",
                "",
                heading,
                f"{score_part}**{prize}** · до {deadline}",
                f"{loc} · {ai_label}",
            ]
        )
        summary = str(ev.get("summaryRu") or "").strip()
        if summary:
            parts.append(f"> {_truncate(summary, 130)}")

    return "\n".join(parts)


def build_digest_keyboard(items: list[dict[str, Any]], mini_app_url: str) -> InlineKeyboardMarkup:
    ids = []
    for item in items[:10]:
        ev_id = (item.get("event") or {}).get("id")
        if isinstance(ev_id, int) and ev_id > 0:
            ids.append(str(ev_id))
    start_param = f"digest_{'_'.join(ids)}" if ids else ""

    if mini_app_url:
        sep = "&" if "?" in mini_app_url else "?"
        url = f"{mini_app_url}{sep}startapp={start_param}" if start_param else mini_app_url
        btn = InlineKeyboardButton(
            text="Открыть в Hacko",
            web_app=WebAppInfo(url=url),
            style="primary",
        )
    else:
        url = f"https://t.me/hacko_agent?startapp={start_param}" if start_param else "https://t.me/hacko_agent"
        btn = InlineKeyboardButton(
            text="Открыть в Hacko",
            url=url,
            style="primary",
        )
    return InlineKeyboardMarkup(inline_keyboard=[[btn]])


def format_admin_md(diag: dict[str, Any]) -> str:
    counts = diag.get("counts") or {}
    credits = diag.get("credits") or {}
    cfg = diag.get("config") or {}
    recent = diag.get("recentRuns") or []
    last = recent[0] if recent else None

    lines = [
        "# Система Hacko",
        "",
        "| Показатель | Значение |",
        "| :--- | :--- |",
        f"| Активных | {counts.get('active', 0)} |",
        f"| В архиве | {counts.get('archived', 0)} |",
        f"| В очереди | {counts.get('pendingCandidates', 0)} / {counts.get('totalCandidates', 0)} |",
        f"| Firecrawl (мес.) | {credits.get('firecrawlUsed', 0)} |",
        f"| Tavily (мес.) | {credits.get('tavilyUsed', 0)} / {credits.get('tavilySoftCap', 250)} |",
        f"| OpenRouter сегодня | {credits.get('openrouterUsedToday', 0)} |",
        "",
        (
            f"Ключи: `OR {'OK' if cfg.get('hasOpenRouterKey') else 'MISS'}` · "
            f"`FC {'OK' if cfg.get('hasFirecrawlKey') else 'MISS'}` · "
            f"`TV {'OK' if cfg.get('hasTavilyKey') else 'MISS'}`"
        ),
    ]

    if last:
        lines.extend(
            [
                "",
                "---",
                "",
                f"### Последний запуск #{last.get('id')}",
                f"Статус: `{clean_md_text(last.get('status'))}` ({clean_md_text(last.get('triggerType'))})",
                (
                    f"Fetch `{last.get('candidatesFetched', 0)}` · "
                    f"New `{last.get('eventsInserted', 0)}` · "
                    f"Merge `{last.get('eventsMerged', 0)}` · "
                    f"Reject `{last.get('eventsRejected', 0)}`"
                ),
            ]
        )

    return "\n".join(lines)


def build_admin_keyboard() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [
                InlineKeyboardButton(
                    text="Собрать",
                    callback_data="admin:ingest",
                ),
                InlineKeyboardButton(
                    text="Проверка",
                    callback_data="admin:smoke",
                ),
            ],
            [
                InlineKeyboardButton(
                    text="Обновить",
                    callback_data="admin:refresh",
                )
            ],
        ]
    )


def format_smoke_md(smoke: dict[str, Any]) -> str:
    stage_labels = {
        "direct": "1/3 ict2go и Telegram",
        "search": "2/3 Firecrawl и Tavily",
        "llm": "3/3 OpenRouter :free",
        "done": "Завершено",
    }
    status = str(smoke.get("status") or "running")
    run_id = smoke.get("runId")
    stage = stage_labels.get(str(smoke.get("currentStage") or "direct"), "Проверка...")

    if status == "running":
        return "\n".join(
            [
                f"# Проверка источников #{run_id}",
                "",
                f"Текущий этап: `{stage}`",
            ]
        )

    tag = lambda ok: "OK" if ok else "FAIL"
    ict = smoke.get("ict2go") or {}
    fc = smoke.get("firecrawl") or {}
    tv = smoke.get("tavily") or {}
    or_info = smoke.get("openrouter") or {}
    channels = smoke.get("tmeChannels") or {}

    fc_res = clean_md_text(fc.get("reason") or f"{fc.get('chars', 0)} симв.")
    tv_res = clean_md_text(tv.get("reason") or f"{tv.get('count', 0)} рез.")
    or_res = clean_md_text(or_info.get("reason") or or_info.get("model") or "-")

    lines = [
        f"# Проверка источников #{run_id}",
        "",
        f"Статус: `{clean_md_text(status)}`",
        "",
        "| Источник | Статус | Результат |",
        "| :--- | :--- | :--- |",
        f"| ict2go | {tag(ict.get('ok'))} | {ict.get('count', 0)} соб. |",
        f"| Firecrawl v2 | {tag(fc.get('ok'))} | {fc_res} |",
        f"| Tavily | {tag(tv.get('ok'))} | {tv_res} |",
        f"| OpenRouter :free | {tag(or_info.get('ok'))} | {or_res} |",
    ]

    if channels:
        lines.extend(["", "---", "", "### Telegram-каналы", ""])
        for h, info in channels.items():
            reason = f" ({clean_md_text(info.get('reason'))})" if info.get("reason") else ""
            lines.append(f"- @{clean_md_text(h)}: `{tag(info.get('ok'))}`, {info.get('posts', 0)} пост.{reason}")

    return "\n".join(lines)
