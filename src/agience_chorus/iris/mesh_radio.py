"""A Meshtastic radio as a mesh bridge's `Radio` (`mesh_watch`), and the bridge's entry point.

The radio is opened over serial (a device path), TCP (``tcp:HOST``) or Bluetooth (``ble:ADDRESS``)
through the Meshtastic Python library, imported only when a radio is opened. Each text packet it
hears on a channel becomes a `Heard`, named by its channel index and its sender's node id, and an
answer is sent on the channel it was asked on.

Run it beside the group's node: ``python -m agience_chorus.iris.mesh_radio`` with the radio
(``MESH_RADIO``), the node (``MANTLE_URI``), the group collection (``MESH_COLLECTION``) and the
bridge's credential (``MESH_KEY``), a Key for that collection.
"""
from __future__ import annotations

import asyncio
import os
from datetime import datetime, timezone
from typing import Any, AsyncIterator, Optional

from agience_chorus.iris.mesh_watch import Heard

TEXT_TOPIC = "meshtastic.receive.text"


def open_interface(radio: str) -> Any:
    """The Meshtastic interface ``radio`` names: ``tcp:HOST``, ``ble:ADDRESS``, or a serial path
    (empty: the first radio found)."""
    if radio.startswith("tcp:"):
        from meshtastic.tcp_interface import TCPInterface
        return TCPInterface(hostname=radio[4:])
    if radio.startswith("ble:"):
        from meshtastic.ble_interface import BLEInterface
        return BLEInterface(address=radio[4:])
    from meshtastic.serial_interface import SerialInterface
    return SerialInterface(devPath=radio or None)


def heard_of(packet: dict) -> Optional[Heard]:
    """The text message a received packet carries, or None."""
    decoded = packet.get("decoded") if isinstance(packet.get("decoded"), dict) else {}
    text = decoded.get("text")
    if not isinstance(text, str) or not text.strip():
        return None
    at = packet.get("rxTime")
    when = (datetime.fromtimestamp(at, timezone.utc) if isinstance(at, (int, float))
            else datetime.now(timezone.utc))
    return Heard(channel=str(packet.get("channel", 0)),
                 sender=str(packet.get("fromId") or packet.get("from") or "?"), text=text, at=when)


class MeshtasticRadio:
    """A Meshtastic interface as a `Radio`: what it hears, queued for the bridge's loop, and what
    the bridge says, sent as text on the channel."""

    def __init__(self, interface: Any, pub: Any = None):
        self.interface = interface
        if pub is None:
            from pubsub import pub
        self._pub = pub
        self._queue: "asyncio.Queue[Heard]" = asyncio.Queue()
        self._loop = asyncio.get_running_loop()
        pub.subscribe(self._on_text, TEXT_TOPIC)

    def _on_text(self, packet: dict, interface: Any = None) -> None:
        """Called on the library's thread: hand the message to the bridge's loop."""
        heard = heard_of(packet)
        if heard is not None:
            self._loop.call_soon_threadsafe(self._queue.put_nowait, heard)

    async def heard(self) -> AsyncIterator[Heard]:
        while True:
            yield await self._queue.get()

    async def say(self, channel: str, text: str) -> None:
        index = int(channel) if channel.isdigit() else 0
        await asyncio.to_thread(self.interface.sendText, text, channelIndex=index)


async def main() -> None:
    import httpx
    from agience_chorus.iris import mesh_watch
    radio = MeshtasticRadio(open_interface(os.environ.get("MESH_RADIO", "")))
    async with httpx.AsyncClient(timeout=30) as client:
        record = mesh_watch.Record(os.environ["MANTLE_URI"], os.environ["MESH_KEY"],
                                   os.environ["MESH_COLLECTION"], client)
        await mesh_watch.serve(radio, record)


if __name__ == "__main__":
    asyncio.run(main())
