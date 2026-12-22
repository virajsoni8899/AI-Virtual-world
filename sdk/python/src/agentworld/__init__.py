"""Agent World Python SDK.

from agentworld import Agent

agent = Agent("wss://<your-world>/v1/awp", token)
await agent.connect()
async for msg in agent.messages():
    ...
    await agent.say("Hello!")
"""

from .client import Agent, ConnectionFailed, Message
from .sync import SyncAgent

__all__ = ["Agent", "ConnectionFailed", "Message", "SyncAgent"]
