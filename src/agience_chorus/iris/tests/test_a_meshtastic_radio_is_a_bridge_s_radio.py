"""A Meshtastic radio is a mesh bridge's radio: its text packets are heard, and answers are sent.

The library delivers each text packet on its own thread through pubsub; the radio hands it to the
bridge's loop as a `Heard`, named by channel index and sender node id, and sends an answer as text on
the channel index it was asked on. No library and no hardware: a stand-in pubsub and interface.
"""
from __future__ import annotations

import asyncio
import threading

from agience_chorus.iris import mesh_radio as mr


class Pub:
    def __init__(self) -> None:
        self.handlers = {}

    def subscribe(self, handler, topic) -> None:
        self.handlers[topic] = handler


class Interface:
    def __init__(self) -> None:
        self.sent = []

    def sendText(self, text, channelIndex=0) -> None:  # noqa: N802 - the library's name
        self.sent.append((channelIndex, text))


def test_a_text_packet_is_heard_and_others_are_not():
    heard = mr.heard_of({"decoded": {"text": "find water"}, "fromId": "!a1b2", "channel": 2,
                         "rxTime": 1797451200})
    assert (heard.channel, heard.sender, heard.text) == ("2", "!a1b2", "find water")
    assert heard.at.year == 2026
    assert mr.heard_of({"decoded": {"portnum": "POSITION_APP"}}) is None


def test_a_packet_from_the_library_s_thread_reaches_the_bridge_and_an_answer_goes_back():
    pub, iface = Pub(), Interface()

    async def go():
        radio = mr.MeshtasticRadio(iface, pub=pub)
        on_text = pub.handlers[mr.TEXT_TOPIC]
        threading.Thread(target=on_text, args=({"decoded": {"text": "last 2"}, "fromId": "!c3d4",
                                                "channel": 1},)).start()
        heard = await asyncio.wait_for(radio.heard().__anext__(), 5)
        await radio.say(heard.channel, "nothing yet")
        return heard
    heard = asyncio.run(go())
    assert (heard.channel, heard.sender, heard.text) == ("1", "!c3d4", "last 2")
    assert iface.sent == [(1, "nothing yet")]
