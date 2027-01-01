from __future__ import annotations

import asyncio
import logging
from typing import Any

import aiohttp
from aiohttp import web
from aiogram import Bot, Dispatcher, F, Router
from aiogram.exceptions import TelegramBadRequest
from aiogram.filters import Command
from aiogram.types import (
    BotCommand,
    CallbackQuery,
    InlineKeyboardMarkup,
    InputRichMessage,
    MenuButtonWebApp,
    Message,
    WebAppInfo,
)

from config import load_config
from formatting import (
    build_admin_keyboard,
    build_digest_keyboard,
    build_start_keyboard,
    format_admin_md,
    format_digest_md,
    format_help_md,
    format_smoke_md,
    format_start_md,
)

logging.basicConfig(level=logging.INFO, format="[%(levelname)s] %(message)s")
log = logging.getLogger("hacko-bot")

cfg = load_config()
router = Router()
http_session: aiohttp.ClientSession | None = None
bg_tasks: set[asyncio.Task[Any]] = set()


def is_owner(user_id: int | None) -> bool:
    return bool(cfg.admin_id and user_id == cfg.admin_id)


async def api_get(path: str) -> dict[str, Any]:
    assert http_session is not None
    async with http_session.get(f"{cfg.api_base_url}{path}", timeout=aiohttp.ClientTimeout(total=15)) as resp:
        return await resp.json()


async def api_post(path: str) -> dict[str, Any]:
    assert http_session is not None
    async with http_session.post(f"{cfg.api_base_url}{path}", timeout=aiohttp.ClientTimeout(total=15)) as resp:
        return await resp.json()


async def send_rich(
    bot: Bot,
    chat_id: int,
    markdown: str,
    reply_markup: InlineKeyboardMarkup | None = None,
) -> Message:
    try:
        return await bot.send_rich_message(
            chat_id=chat_id,
            rich_message=InputRichMessage(markdown=markdown),
            reply_markup=reply_markup,
        )
    except TelegramBadRequest as exc:
        log.warning("send_rich_message failed, falling back to plain message: %s", exc)
        return await bot.send_message(
            chat_id=chat_id,
            text=markdown,
            parse_mode=None,
            disable_web_page_preview=True,
            reply_markup=reply_markup,
        )


async def edit_rich(
    bot: Bot,
    chat_id: int,
    message_id: int,
    markdown: str,
    reply_markup: InlineKeyboardMarkup | None = None,
) -> None:
    try:
        await bot.edit_message_text(
            chat_id=chat_id,
            message_id=message_id,
            rich_message=InputRichMessage(markdown=markdown),
            reply_markup=reply_markup,
        )
    except TelegramBadRequest as exc:
        if "message is not modified" not in str(exc).lower():
            log.warning("edit_message_text (rich) failed: %s", exc)


async def _poll_smoke_and_edit(bot: Bot, chat_id: int, message_id: int) -> None:
    last_md = ""
    for _ in range(36):
        await asyncio.sleep(2.5)
        try:
            data = await api_get("/internal/smoke")
            smoke = data.get("smoke")
            if not smoke:
                break
            md = format_smoke_md(smoke)
            if md != last_md:
                last_md = md
                await edit_rich(bot, chat_id, message_id, md)
            if smoke.get("status") != "running":
                break
        except Exception as exc:
            log.warning("Smoke poll error: %s", exc)
            break


def _spawn(coro: Any) -> None:
    task = asyncio.create_task(coro)
    bg_tasks.add(task)
    task.add_done_callback(bg_tasks.discard)


@router.message(Command("start"))
async def cmd_start(message: Message) -> None:
    if not is_owner(message.from_user.id if message.from_user else None):
        uid = message.from_user.id if message.from_user else 0
        await message.answer(f"Доступ ограничен. Бот работает в личном режиме.\nВаш ID: {uid}")
        return
    assert message.bot is not None
    await send_rich(
        message.bot,
        message.chat.id,
        format_start_md(),
        reply_markup=build_start_keyboard(cfg.mini_app_url),
    )


@router.message(Command("help"))
async def cmd_help(message: Message) -> None:
    if not is_owner(message.from_user.id if message.from_user else None):
        return
    assert message.bot is not None
    await send_rich(message.bot, message.chat.id, format_help_md())


@router.message(Command("digest"))
async def cmd_digest(message: Message) -> None:
    if not is_owner(message.from_user.id if message.from_user else None):
        return
    assert message.bot is not None
    data = await api_get("/internal/digest")
    items = data.get("items") or []
    mini_app_url = str(data.get("miniAppUrl") or cfg.mini_app_url)
    await send_rich(
        message.bot,
        message.chat.id,
        format_digest_md(items),
        reply_markup=build_digest_keyboard(items, mini_app_url) if items else None,
    )


@router.message(Command("smoke"))
async def cmd_smoke(message: Message) -> None:
    if not is_owner(message.from_user.id if message.from_user else None):
        return
    assert message.bot is not None
    data = await api_post("/internal/smoke")
    smoke = data.get("smoke") or {"runId": data.get("runId"), "status": "running", "currentStage": "direct"}
    sent = await send_rich(message.bot, message.chat.id, format_smoke_md(smoke))
    _spawn(_poll_smoke_and_edit(message.bot, sent.chat.id, sent.message_id))


@router.message(Command("admin"))
async def cmd_admin(message: Message) -> None:
    if not is_owner(message.from_user.id if message.from_user else None):
        return
    assert message.bot is not None
    data = await api_get("/internal/diagnostics")
    diag = data.get("diag") or {}
    await send_rich(
        message.bot,
        message.chat.id,
        format_admin_md(diag),
        reply_markup=build_admin_keyboard(),
    )


@router.callback_query(F.data == "user:digest")
async def cb_digest(callback: CallbackQuery) -> None:
    if not is_owner(callback.from_user.id):
        await callback.answer("Доступ ограничен", show_alert=True)
        return
    await callback.answer("Готовлю подборку...")
    data = await api_get("/internal/digest")
    items = data.get("items") or []
    mini_app_url = str(data.get("miniAppUrl") or cfg.mini_app_url)
    if callback.message and callback.bot:
        await send_rich(
            callback.bot,
            callback.message.chat.id,
            format_digest_md(items),
            reply_markup=build_digest_keyboard(items, mini_app_url) if items else None,
        )


@router.callback_query(F.data == "admin:open")
async def cb_admin_open(callback: CallbackQuery) -> None:
    if not is_owner(callback.from_user.id):
        await callback.answer("Доступ ограничен", show_alert=True)
        return
    await callback.answer()
    data = await api_get("/internal/diagnostics")
    if callback.message and callback.bot:
        await send_rich(
            callback.bot,
            callback.message.chat.id,
            format_admin_md(data.get("diag") or {}),
            reply_markup=build_admin_keyboard(),
        )


@router.callback_query(F.data == "admin:refresh")
async def cb_admin_refresh(callback: CallbackQuery) -> None:
    if not is_owner(callback.from_user.id):
        await callback.answer("Доступ ограничен", show_alert=True)
        return
    data = await api_get("/internal/diagnostics")
    if isinstance(callback.message, Message) and callback.bot:
        await edit_rich(
            callback.bot,
            callback.message.chat.id,
            callback.message.message_id,
            format_admin_md(data.get("diag") or {}),
            reply_markup=build_admin_keyboard(),
        )
    await callback.answer("Обновлено")


@router.callback_query(F.data == "admin:ingest")
async def cb_admin_ingest(callback: CallbackQuery) -> None:
    if not is_owner(callback.from_user.id):
        await callback.answer("Доступ ограничен", show_alert=True)
        return
    data = await api_post("/internal/ingest")
    await callback.answer(f"Сбор запущен (#{data.get('runId')})", show_alert=True)


@router.callback_query(F.data == "admin:smoke")
async def cb_admin_smoke(callback: CallbackQuery) -> None:
    if not is_owner(callback.from_user.id):
        await callback.answer("Доступ ограничен", show_alert=True)
        return
    data = await api_post("/internal/smoke")
    smoke = data.get("smoke") or {"runId": data.get("runId"), "status": "running", "currentStage": "direct"}
    await callback.answer(f"Проверка #{smoke.get('runId')}")
    if isinstance(callback.message, Message) and callback.bot:
        sent = await send_rich(callback.bot, callback.message.chat.id, format_smoke_md(smoke))
        _spawn(_poll_smoke_and_edit(callback.bot, sent.chat.id, sent.message_id))


def create_hook_app(bot: Bot) -> web.Application:
    app = web.Application()

    async def push_digest(request: web.Request) -> web.Response:
        if not cfg.admin_id:
            return web.json_response({"ok": False, "error": "ADMIN_TELEGRAM_ID not set"}, status=400)
        body = await request.json()
        items = body.get("items") or []
        if items:
            await send_rich(
                bot,
                cfg.admin_id,
                format_digest_md(items),
                reply_markup=build_digest_keyboard(items, cfg.mini_app_url),
            )
        return web.json_response({"ok": True})

    app.router.add_post("/internal/push-digest", push_digest)
    return app


async def main() -> None:
    global http_session
    http_session = aiohttp.ClientSession()
    bot = Bot(token=cfg.bot_token)
    dp = Dispatcher()
    dp.include_router(router)

    await bot.delete_webhook(drop_pending_updates=False)
    await bot.set_my_commands(
        [
            BotCommand(command="start", description="Меню и запуск Hacko"),
            BotCommand(command="digest", description="Топ совпадений"),
            BotCommand(command="smoke", description="Проверка источников"),
            BotCommand(command="admin", description="Состояние базы и сбор"),
            BotCommand(command="help", description="Справка"),
        ]
    )
    if cfg.mini_app_url:
        await bot.set_chat_menu_button(
            menu_button=MenuButtonWebApp(
                text="Hacko",
                web_app=WebAppInfo(url=cfg.mini_app_url),
            )
        )
        log.info("Menu button synced: %s", cfg.mini_app_url)

    hook_app = create_hook_app(bot)
    runner = web.AppRunner(hook_app)
    await runner.setup()
    site = web.TCPSite(runner, "127.0.0.1", cfg.hook_port)
    await site.start()
    log.info("Internal hook listening on http://127.0.0.1:%d", cfg.hook_port)
    log.info("Starting polling for @hacko_agent...")

    try:
        await dp.start_polling(bot)
    finally:
        await runner.cleanup()
        if http_session:
            await http_session.close()
        await bot.session.close()


if __name__ == "__main__":
    asyncio.run(main())
