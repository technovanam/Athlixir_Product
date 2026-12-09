/*
 * ATHLIXIR Sleeve firmware — Phase 1 (protocol v1)
 * Board : Seeed Studio XIAO ESP32S3
 * Sensors: Muscle BioAmp Patchy (EMG, analog) + Adafruit ADXL375 (I2C)
 * Link  : USB cable (Web Serial, Chrome/Edge on a laptop). BLE is off unless USE_BLE=1.
 *         See docs/SLEEVE_API_CONTRACT.md
 *
 * Wiring (same on both legs):
 *   D1  (GPIO2) <- Patchy OUT
 *   D9  (GPIO8) <-> ADXL375 SDA
 *   D10 (GPIO9) <-> ADXL375 SCL
 *   D8  (GPIO7) <- self-lock switch SIG
 *   3V3 -> Patchy VCC, ADXL VIN, switch "5V" pin
 *   GND -> Patchy GND, ADXL GND, switch GND
 *
 * >>> Set LEG below before uploading: 'L' for the left sleeve, 'R' for the right. <<<
 */

#include <Arduino.h>
#include <Wire.h>
#ifndef USE_BLE
#define USE_BLE 0               // 0 = wired USB only (default). 1 = also Bluetooth.
#endif
#if USE_BLE
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>
#endif
#include "esp_sleep.h"

// ---------------- user settings ----------------
#define LEG 'L'                 // 'L' or 'R'
#define SWITCH_ON_LEVEL HIGH    // level on SIG when latched ON / pressed; flip to LOW if reversed
#define USE_SWITCH_SLEEP 1      // 0 = ignore the switch (useful while testing on USB)
// 0 = self-locking switch (pod 1): ON = run, OFF = sleep.
// 1 = momentary push button (pod 2): press = wake, hold 2 s = sleep.
#define SWITCH_MOMENTARY 0
// 1 = BENCH TEST: bare XIAO, nothing wired. Ignores the switch and sends SIMULATED
//     muscle + impact signals over Bluetooth as "ATHLIXIR-L-SIM". The app saves these
//     sessions labelled "Simulated". Never use for real athlete data.
#ifndef BENCH_SIM
#define BENCH_SIM 0
#endif
#if BENCH_SIM
#undef USE_SWITCH_SLEEP
#define USE_SWITCH_SLEEP 0
#endif
// ------------------------------------------------

#define FW_VERSION 120          // 1.2.0 (USB wired only by default)

// Pins (XIAO ESP32S3 labels -> GPIO)
static const int PIN_EMG = 2;   // D1 (ADC1_CH1)
static const int PIN_SDA = 8;   // D9
static const int PIN_SCL = 9;   // D10
static const int PIN_SW  = 7;   // D8

// Rates
static const uint32_t EMG_PERIOD_US = 1000;  // 1000 Hz
static const uint32_t ACC_PERIOD_US = 5000;  // 200 Hz
static const uint8_t  N_EMG = 20;            // 20 ms per packet
static const uint8_t  N_ACC = 4;

// ADXL375
static const uint8_t ADXL_ADDR = 0x53;
static const uint8_t REG_DEVID = 0x00, REG_BW_RATE = 0x2C, REG_POWER_CTL = 0x2D,
                     REG_DATA_FORMAT = 0x31, REG_DATAX0 = 0x32;

// BLE UUIDs (must match the web app)
#define SERVICE_UUID "6e7a0001-6a1b-4c3d-9e8f-a71b2c3d4e5f"
#define DATA_UUID    "6e7a0002-6a1b-4c3d-9e8f-a71b2c3d4e5f"
#define CTRL_UUID    "6e7a0003-6a1b-4c3d-9e8f-a71b2c3d4e5f"
#define STATUS_UUID  "6e7a0004-6a1b-4c3d-9e8f-a71b2c3d4e5f"

#if USE_BLE
static BLECharacteristic *dataChr = nullptr;
static BLECharacteristic *statusChr = nullptr;
#endif
static volatile bool connected = false;
static volatile bool streaming = false;
static bool usbStreaming = false;  // wired mode: web app talks over USB serial
static bool adxlOk = false;

static uint8_t  pkt[10 + 2 * N_EMG + 6 * N_ACC];
static uint16_t seq = 0;
static uint8_t  emgCount = 0, accCount = 0;
static uint32_t nextEmgUs = 0, nextAccUs = 0;
static uint8_t  lastAcc[6] = {0};

// ---------- small helpers ----------
static void put16(uint8_t *p, uint16_t v) { p[0] = v & 0xFF; p[1] = v >> 8; }
static void put32(uint8_t *p, uint32_t v) { for (int i = 0; i < 4; i++) p[i] = (v >> (8 * i)) & 0xFF; }

#if BENCH_SIM
// Simulated gait: ~85 steps/min per leg. Muscle burst before each foot strike, impact spike at strike.
static const float SIM_STEP_S = 60.0f / 85.0f;
static float simPhase(uint32_t us) { float t = us * 1e-6f; return t / SIM_STEP_S - floorf(t / SIM_STEP_S); }
static uint16_t simEmg(uint32_t us) {
  float ph = simPhase(us);
  float env = (ph > 0.55f && ph < 0.95f) ? sinf((ph - 0.55f) / 0.4f * 3.14159f) : 0.05f;
  float noise = (float)((int)(esp_random() % 2001) - 1000) / 1000.0f;
  int v = 2048 + (int)(noise * (60 + 700 * env));
  return (uint16_t)constrain(v, 0, 4095);
}
static void simAcc(uint32_t us, uint8_t *raw) {
  float ph = simPhase(us);
  const float LSB_PER_G = 20.5f;  // ADXL375: 49 mg/LSB
  float z = 1.0f + 0.6f * sinf(ph * 6.2832f);
  if (ph < 0.06f) z += 8.0f * (1.0f - ph / 0.06f);       // foot-strike impact
  float x = 0.4f * sinf(ph * 6.2832f + 1.0f), y = 0.2f * cosf(ph * 6.2832f);
  int16_t v[3] = {(int16_t)(x * LSB_PER_G), (int16_t)(y * LSB_PER_G), (int16_t)(z * LSB_PER_G)};
  for (int i = 0; i < 3; i++) put16(&raw[2 * i], (uint16_t)v[i]);
}
#endif

static bool adxlWrite(uint8_t reg, uint8_t val) {
  Wire.beginTransmission(ADXL_ADDR);
  Wire.write(reg); Wire.write(val);
  return Wire.endTransmission() == 0;
}

static bool adxlRead(uint8_t reg, uint8_t *buf, uint8_t n) {
  Wire.beginTransmission(ADXL_ADDR);
  Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom((int)ADXL_ADDR, (int)n) != n) return false;
  for (uint8_t i = 0; i < n; i++) buf[i] = Wire.read();
  return true;
}

static bool adxlBegin() {
  uint8_t id = 0;
  if (!adxlRead(REG_DEVID, &id, 1) || id != 0xE5) {
    Serial.printf("ADXL375 not found (DEVID=0x%02X). Check SDA=D9, SCL=D10, 3V3, GND.\n", id);
    return false;
  }
  adxlWrite(REG_DATA_FORMAT, 0x0B);  // ADXL375 requires bits D3, D1, D0 set
  adxlWrite(REG_BW_RATE, 0x0B);      // 200 Hz output rate
  adxlWrite(REG_POWER_CTL, 0x08);    // measure mode
  Serial.println("ADXL375 OK");
  return true;
}

// USB wired frames: A5 5A <type> <len> <payload...> <xor of payload>
// type 1 = data packet (same bytes as BLE), type 2 = status (same 4 bytes as BLE)
static void usbFrame(uint8_t type, const uint8_t *d, uint8_t n) {
  uint8_t h[4] = {0xA5, 0x5A, type, n}, x = 0;
  for (uint8_t i = 0; i < n; i++) x ^= d[i];
  Serial.write(h, 4); Serial.write(d, n); Serial.write(&x, 1);
}

static void updateStatus() {
  uint8_t s[4];
  s[0] = (streaming ? 1 : 0) | (adxlOk ? 2 : 0);  // bit2 (battery valid) = 0: no divider fitted
  if (BENCH_SIM) s[0] |= 8;                        // bit3 = simulated signals
  s[1] = 0;
  put16(&s[2], FW_VERSION);
#if USE_BLE
  statusChr->setValue(s, 4);
  if (connected) statusChr->notify();
#endif
  usbFrame(2, s, 4);
}

static void resetPacket() {
  emgCount = 0; accCount = 0;
  pkt[0] = 1;
  pkt[1] = (LEG == 'R') ? 1 : 0;
  pkt[8] = N_EMG;
  pkt[9] = N_ACC;
}

static bool switchIsOn() { return digitalRead(PIN_SW) == SWITCH_ON_LEVEL; }

static void goToSleep() {
  Serial.println("Switch OFF -> deep sleep. Turn the switch ON to wake.");
  Serial.flush();
  streaming = false;
#if SWITCH_MOMENTARY
  // Wait until the button is released, otherwise it would wake straight away.
  while (switchIsOn()) delay(10);
  delay(50);
#endif
  esp_sleep_enable_ext0_wakeup((gpio_num_t)PIN_SW, SWITCH_ON_LEVEL == HIGH ? 1 : 0);
  esp_deep_sleep_start();
}

#if USE_BLE
// ---------- BLE callbacks ----------
class ServerCB : public BLEServerCallbacks {
  void onConnect(BLEServer *) override { connected = true; Serial.println("Phone connected"); }
  void onDisconnect(BLEServer *s) override {
    connected = false; streaming = false;
    Serial.println("Phone disconnected -> advertising again");
    s->getAdvertising()->start();
  }
};

class CtrlCB : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic *c) override {
    auto v = c->getValue();  // String on core 3.x, std::string on 2.x
    if (v.length() < 1) return;
    streaming = (uint8_t)v[0] == 0x01;
    resetPacket();
    nextEmgUs = micros();
    nextAccUs = nextEmgUs;
    Serial.println(streaming ? "Streaming START" : "Streaming STOP");
    updateStatus();
  }
};
#endif

void setup() {
  Serial.begin(115200);
  delay(300);
  pinMode(PIN_SW, INPUT_PULLDOWN);

#if USE_SWITCH_SLEEP && !SWITCH_MOMENTARY
  if (!switchIsOn()) goToSleep();
#endif
#if USE_SWITCH_SLEEP && SWITCH_MOMENTARY
  // Woken by a press: wait for release so the same press isn't read as "hold".
  while (switchIsOn()) delay(10);
#endif

  analogReadResolution(12);
  analogSetPinAttenuation(PIN_EMG, ADC_11db);  // full 0-3.3 V range

  Wire.begin(PIN_SDA, PIN_SCL);
  Wire.setClock(400000);
  adxlOk = adxlBegin();

  char name[20];
#if BENCH_SIM
  adxlOk = true;  // accel is simulated
  snprintf(name, sizeof(name), "ATHLIXIR-%c-SIM", LEG);
  Serial.println("BENCH_SIM: sending SIMULATED signals (no sensors needed)");
#else
  snprintf(name, sizeof(name), "ATHLIXIR-%c", LEG);
#endif
#if USE_BLE
  BLEDevice::init(name);
  BLEDevice::setMTU(247);
  BLEServer *server = BLEDevice::createServer();
  server->setCallbacks(new ServerCB());
  BLEService *svc = server->createService(SERVICE_UUID);

  dataChr = svc->createCharacteristic(DATA_UUID, BLECharacteristic::PROPERTY_NOTIFY);
  dataChr->addDescriptor(new BLE2902());

  BLECharacteristic *ctrl = svc->createCharacteristic(
      CTRL_UUID, BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR);
  ctrl->setCallbacks(new CtrlCB());

  statusChr = svc->createCharacteristic(
      STATUS_UUID, BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY);
  statusChr->addDescriptor(new BLE2902());

  svc->start();
  BLEAdvertising *adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(SERVICE_UUID);
  adv->setScanResponse(true);
  BLEDevice::startAdvertising();
#endif

  resetPacket();
  updateStatus();
  Serial.printf("%s ready (USB). Open the ATHLIXIR site > Sleeve > USB under %s leg\n", name, LEG == 'L' ? "Left" : "Right");
}

static void handleUsb() {
  while (Serial.available()) {
    int c = Serial.read();
    if (c == 'S') { usbStreaming = true;  streaming = true;  resetPacket(); nextEmgUs = micros(); nextAccUs = nextEmgUs; updateStatus(); }
    else if (c == 'X') { usbStreaming = false; if (!connected) streaming = false; updateStatus(); }
    else if (c == 'I') updateStatus();
  }
}

void loop() {
  handleUsb();
#if USE_SWITCH_SLEEP && !SWITCH_MOMENTARY
  static uint32_t offSince = 0;
  if (!switchIsOn()) {
    if (offSince == 0) offSince = millis();
    if (millis() - offSince > 500) goToSleep();
  } else {
    offSince = 0;
  }
#endif
#if USE_SWITCH_SLEEP && SWITCH_MOMENTARY
  static uint32_t pressedSince = 0;
  if (switchIsOn()) {
    if (pressedSince == 0) pressedSince = millis();
    if (millis() - pressedSince > 2000) goToSleep();  // hold 2 s to switch off
  } else {
    pressedSince = 0;
  }
#endif

  if (!((connected && streaming) || usbStreaming)) { delay(5); return; }

  uint32_t now = micros();

  // EMG at 1000 Hz
  if ((int32_t)(now - nextEmgUs) >= 0) {
    if (emgCount == 0) put32(&pkt[4], nextEmgUs);
#if BENCH_SIM
    put16(&pkt[10 + 2 * emgCount], simEmg(nextEmgUs));
#else
    put16(&pkt[10 + 2 * emgCount], (uint16_t)analogRead(PIN_EMG));
#endif
    emgCount++;
    nextEmgUs += EMG_PERIOD_US;
    // If we fell far behind (e.g. BLE stall), resync instead of bursting.
    if ((int32_t)(now - nextEmgUs) > 20000) nextEmgUs = now + EMG_PERIOD_US;
  }

  // ADXL375 at 200 Hz
  if ((int32_t)(now - nextAccUs) >= 0 && accCount < N_ACC) {
    uint8_t raw[6] = {0};
#if BENCH_SIM
    simAcc(nextAccUs, raw); memcpy(lastAcc, raw, 6);
#else
    if (adxlOk && adxlRead(REG_DATAX0, raw, 6)) memcpy(lastAcc, raw, 6);
    else memcpy(raw, lastAcc, 6);
#endif
    memcpy(&pkt[10 + 2 * N_EMG + 6 * accCount], raw, 6);  // already little-endian int16 x,y,z
    accCount++;
    nextAccUs += ACC_PERIOD_US;
    if ((int32_t)(now - nextAccUs) > 20000) nextAccUs = now + ACC_PERIOD_US;
  }

  if (emgCount >= N_EMG) {
    while (accCount < N_ACC) {  // repeat last reading if an accel slot was skipped
      memcpy(&pkt[10 + 2 * N_EMG + 6 * accCount], lastAcc, 6);
      accCount++;
    }
    put16(&pkt[2], seq++);
#if USE_BLE
    if (connected && streaming) { dataChr->setValue(pkt, sizeof(pkt)); dataChr->notify(); }
#endif
    if (usbStreaming) usbFrame(1, pkt, sizeof(pkt));
    resetPacket();
  }
}
