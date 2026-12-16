# Voice Me

Voice Me is an offline dictation app for Apple Silicon Macs. The Electron settings window controls the shortcut, microphone, language, model downloads, automatic paste, and vocabulary.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/dictation-dark.png">
  <img alt="Voice Me Dictation settings" src="docs/screenshots/dictation-light.png" width="640">
</picture>

<table>
  <tr>
    <td>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/models-dark.png">
        <img alt="Models tab with Whisper and Qwen downloads" src="docs/screenshots/models-light.png">
      </picture>
    </td>
    <td>
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/vocabulary-dark.png">
        <img alt="Vocabulary tab" src="docs/screenshots/vocabulary-light.png">
      </picture>
    </td>
  </tr>
</table>

## Run the app

On an Apple Silicon Mac with Node.js 22.12 or newer, CMake, and Xcode command-line tools:

```sh
npm ci
npm run package:mac
open --env ELECTRON_RUN_AS_NODE= 'release/mac-arm64/Voice Me.app'
```

The build produces a locally signed macOS app. You can also open it from Finder. For permission tests, launch the app bundle this way so macOS identifies Voice Me as the requester. For UI development, run `npm run build` once, then `npm start`.

1. In **Models**, download a Whisper model. Voice Me suggests one based on the Mac’s memory. Choose **Use model** to switch between installed models, and **Delete** to free disk space by removing an unused model. Download **Qwen3 4B Instruct** if you want optional cleanup. To delete Qwen later, first turn off transcript cleanup under **Dictation**.
2. In **Dictation**, allow Microphone access. Enable Accessibility in macOS System Settings to use automatic paste. If macOS asks you to relaunch after enabling it, quit Voice Me from the menu bar and reopen it.
3. Place the cursor in an editable field. Hold **⌥ ⇧ Space**, speak, and release. Change the shortcut in Settings if another app uses that combination.
4. Keep the cursor in the same field while Voice Me transcribes. If an app does not expose the starting field through Accessibility, Voice Me can paste at the current cursor in the original app. Use **Copy** in Voice Me if automatic paste fails.

If Accessibility shows Voice Me as enabled after an app rebuild but Voice Me still requests it, remove the old Voice Me entry from **Privacy & Security → Accessibility**, then reopen Voice Me and click **Enable**. Local ad-hoc signing ties each build to a separate code signature. To remove only Voice Me's stale entry from Terminal, run `tccutil reset Accessibility com.maxscripts.voiceme`.

Model files and settings live under `~/Library/Application Support/Voice Me`. Model downloads are checksum-verified. The microphone is captured for the duration of a dictation only. Audio stays in memory, and the last transcript remains in memory until Voice Me quits. Model execution does not require an internet connection, API key, or local HTTP server.

## Build layout

- `src/` contains the Electron main process, React settings, recording overlay, and audio capture.
- `native/MacBridge.swift` registers the hold-to-talk shortcut and handles paste into the original macOS app.
- `native/whisper.cpp` runs Whisper with Metal and keeps the model loaded across recordings.
- `src/cleanup.ts` runs the optional Qwen model in a separate Electron utility process.

Use `npm run typecheck` for TypeScript checks. Recording is capped at two minutes per shortcut hold.

## Package for GitHub Releases

Install a [Developer ID Application signing identity](https://developer.apple.com/help/account/certificates/create-developer-id-certificates/) and its private key in your macOS Keychain. Store Apple notarization credentials locally with `xcrun notarytool store-credentials voice-me-notary`.

```sh
npm run package:mac:release
```

The command builds the Apple Silicon app with Hardened Runtime, submits the app and DMG for notarization, and verifies both stapled tickets. It puts the DMG and `SHA256SUMS.txt` under `release/v<version>-standard/`. Attach those files to the GitHub release for the matching version after the checks pass. Users download the models on first setup.
