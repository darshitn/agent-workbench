# Agent Workbench

<!-- impeccable:product-schema 1 -->

## Platform

The landing page runs in a web browser. The desktop preview runs on Windows x64, Apple silicon Macs, and Intel Macs.

## Audience

Developers who work in several local repositories and use coding agents from a terminal. A visitor deciding whether to install the preview needs to know what happens to a running terminal, a saved conversation, and the account behind it when they change projects.

## Product Purpose

Workbench keeps each project’s terminals and agent profiles together. A developer can switch projects while the app stays open, then return to the previous project and profile. A saved Codex chat can reopen with the account that recorded it.

## Operating Context

Developers install their coding CLIs separately. They add project folders and configure profiles in Workbench. Each CLI handles its own provider connection. Workbench can open a project shell using PowerShell on Windows or zsh on macOS.

## Capabilities and Constraints

- Opening a saved Codex chat with another account starts a new session using a reviewed handoff. The original history stays with its profile. Handoff files can contain private chat excerpts.
- Codex profiles can share a skills directory. A newly opened terminal uses the selected directory for skill discovery and future installs.
- Providers and linked reports supply available quota information. Local Codex session records supply token activity. Available measurements depend on the profile.
- Windows preview installers are unsigned. The Mac preview uses ad hoc signing and awaits notarization. The release channel and package availability determine the visitor’s installation options.
- Agent Workbench is an independent project. The page’s workspace is a browser demonstration with sample data.

## Sources

[Project guide](../README.md) · [Local data and network connections](../PRIVACY.md)
