# ATHLIXIR Sleeve firmware (XIAO ESP32S3)

Streams 1 EMG channel (1000 Hz) + ADXL375 (200 Hz) over Bluetooth LE to the ATHLIXIR web app
on an Android phone (Chrome). Protocol: `docs/SLEEVE_API_CONTRACT.md`.

## 1. Install (once)

1. Install **Arduino IDE 2**.
2. File → Preferences → *Additional boards manager URLs*, add:
   `https://espressif.github.io/arduino-esp32/package_esp32_index.json`
3. Tools → Board → Boards Manager → search **esp32** (by Espressif) → pick version **3.3.x** → Install. (Version 4.0 removed `BLEDevice.h`, so it will not build.)
5. Or skip the IDE: download `ATHLIXIR_LEFT_full_0x0.bin` / `ATHLIXIR_RIGHT_full_0x0.bin` from the `firmware-bin` branch (built by CI) and flash it at address 0x0 with https://espressif.github.io/esptool-js/ in Chrome.
4. No extra libraries are needed (BLE and Wire come with the esp32 package).

## 2. Upload (do this twice: left sleeve, then right sleeve)

1. Open `xiao_sleeve.ino`.
2. Line `#define LEG 'L'` → keep `'L'` for the left board, change to `'R'` for the right board.
3. Tools → Board → **XIAO_ESP32S3**. Tools → Port → the board's COM port.
4. While testing on USB, set `#define USE_SWITCH_SLEEP 0` so the switch can't put it to sleep.
5. Click **Upload**. Open Serial Monitor at **115200** baud. You should see:
   - `ADXL375 OK`
   - `ATHLIXIR-L ready…`

   If you see `ADXL375 not found`, check SDA → D9, SCL → D10, 3V3, GND.

## 3. Switch check

**Pod 2 uses a normal push button** (momentary, GND / 5V / SIG module). Set `#define SWITCH_MOMENTARY 1` for that pod:
press once to switch on (wake), hold for 2 seconds to switch off (sleep). Wire it exactly like the self-lock switch
(GND to GND, "5V" to 3V3, SIG to D8). Pod 1 with the self-locking switch keeps `SWITCH_MOMENTARY 0`.


With `USE_SWITCH_SLEEP 1`: switch OFF puts the board into deep sleep, and switch ON wakes it (it restarts).
If it behaves backwards, change `SWITCH_ON_LEVEL` to `LOW`.

Honest note: deep sleep only stops the XIAO. The Patchy and ADXL375 stay powered from 3V3,
so they still draw a little current while the switch is OFF. Unplug the battery for long storage.

## 4. Connect from the phone

1. On Android, open Chrome → your ATHLIXIR site → **Sleeve**.
2. Tap **Connect L** → pick `ATHLIXIR-L`. Tap **Connect R** → pick `ATHLIXIR-R`.
3. Choose the muscle and activity → **Start** → **Stop** → **Save**.

Needs: Android with Bluetooth and Location turned on, Chrome, and an HTTPS site (Vercel is HTTPS).
iPhone Safari does not support Web Bluetooth.

## Known limits (Phase 1)

- Battery % is not measured (no voltage divider fitted). The app shows "—".
- The Patchy is specified for 5 V. We run it at 3.3 V. Check the signal in the app first.
- EMG values are raw ADC counts (not calibrated mV).
- The ADXL375 is a ±200 g sensor at 49 mg per count, so it is coarse for slow movements like walking.

## USB wired mode (firmware 1.1.0+)
If Bluetooth is not available, plug the pod into a laptop with a USB-C data cable, open the Sleeve page in Chrome/Edge and tap **USB cable** under the leg. The app sends `S` (start), `X` (stop), `I` (status) and the pod replies with framed packets `A5 5A <type> <len> <payload> <xor>` (type 1 = the 74-byte data packet, type 2 = the 4-byte status). Close Arduino IDE first — only one program can use the port.
