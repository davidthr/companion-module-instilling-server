# Innstilling
Choose Companion as the OSC switch in server settings. Paste the one-time key in the secret field. Use the HTTPS origin, including the port if needed. With a private certificate enter its SHA-256 fingerprint from a trusted administrator. Never share the key.
Use one connection per server. OSC Toggle, OSC ON and OSC OFF also control the server focus OSC permission on supported servers. Loss of communication for eight seconds or a server restart requires a fresh ON. OFF blocks further focus commands and does not send a blackout. Check the console for remaining levels. This software permission does not replace an emergency stop.
SHOW locks focus. END SHOW can only lift a lock set by Companion. Choose a show before START. STOP closes the selected checklist only after all channels have been checked. Finish incomplete lists in the app or web.

OSC Toggle, SHOW Toggle and FOCUS Toggle each use one button. The text shows the current server state. A question mark indicates unavailable status. With no recent status, wait for reconnection before pressing again. Select a show before using FOCUS Toggle. The original separate actions remain available. On older servers, enable Allow focus OSC first.

In Presets, open the Toggle category and drag OSC, SHOW or FOCUS onto a button. Each preset handles both directions without a second button.

Under Connections, drag Eos OSC status onto a button. RX means the server has a connected Eos link and received Eos traffic within 20 seconds. NO DATA means no such traffic is confirmed. A question mark means status is unavailable. The eos_osc_status variable reports RX, NO DATA or UNKNOWN. This indicator does not send commands or confirm delivery of outgoing OSC. OSC Toggle controls output permission separately.

## Eos Autosave

Use Innstilling Server and Eos Autosave 1.10.51 or later. For each console, an administrator must turn on Companion under Eos backups on the web. Enabling this lets paired Companion clients control this board, including its configured save macro. No SMB password or board address is needed in Companion.

Open Presets → Eos Autosave and select the console. The six buttons are:

- BACKUP NOW reads saved files, even with automatic backup off.
- AUTOSAVE toggles scheduled, reconnect, OSC-triggered and post-show scans. It preserves the schedule.
- OSC toggles the board's OSC permission independently of focus control. With OSC off, scheduled scans only read saved files.
- SAVE & BACKUP fires the configured save macro and waits for /saved/<alias> from the board before reading files. Set the macro, destination port and reply in the board's OSC settings. Test it outside a show.
- STATUS shows running, paused, error, warning or successful state.
- LAST BACKUP shows the last full success in UTC. A dash means none yet.

SHOW blocks commands. A question mark means no fresh archive status. A failed save is never automatically retried as a macro.
