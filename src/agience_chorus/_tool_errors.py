"""A persona tool that failed says so on MCP's error channel.

A persona tool answers a JSON object as text. A failed call answers `{"status": "error", ...}` or
`{"error": ...}`, or passes on another tool's result marked `isError`. `PersonaMCP` sends that same
text with `isError` set, so a client, a workflow step or a monitor counts the failure without reading
the body, and a caller that reads the body gets the same JSON it always did.
"""

from __future__ import annotations

import json
from typing import Any, Optional

from mcp.server.fastmcp import FastMCP
from mcp.types import CallToolResult, TextContent


def failed(text: str) -> bool:
    """True when a tool's text answer is a JSON object that reports a failure."""
    try:
        answer = json.loads(text)
    except (TypeError, ValueError):
        return False
    return isinstance(answer, dict) and (answer.get("status") == "error" or bool(answer.get("error"))
                                         or answer.get("isError") is True)


def _text(content: Any) -> Optional[str]:
    if isinstance(content, (list, tuple)) and len(content) == 1 and isinstance(content[0], TextContent):
        return content[0].text
    return None


class PersonaMCP(FastMCP):
    """FastMCP whose tool answers that report a failure carry `isError`."""

    async def call_tool(self, name: str, arguments: dict[str, Any]) -> Any:
        result = await super().call_tool(name, arguments)
        if isinstance(result, CallToolResult):
            return result
        content, structured = result if isinstance(result, tuple) else (result, None)
        text = _text(content)
        if text is None or not failed(text):
            return result
        return CallToolResult(content=list(content), structuredContent=structured, isError=True)


__all__ = ["PersonaMCP", "failed"]
