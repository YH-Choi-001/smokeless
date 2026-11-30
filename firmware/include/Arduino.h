// Arduino.h - clean-room subset of the Arduino core API for the RCJ simulator.
// (Not derived from the LGPL Arduino sources; see CLAUDE.md, "Licensing".)
#pragma once

#include <math.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

typedef bool boolean;
typedef uint8_t byte;
typedef uint16_t word;

#define HIGH 0x1
#define LOW 0x0
#define INPUT 0x0
#define OUTPUT 0x1
#define INPUT_PULLUP 0x2

#define PI 3.1415926535897932384626433832795
#define HALF_PI 1.5707963267948966192313216916398
#define TWO_PI 6.283185307179586476925286766559
#define DEG_TO_RAD 0.017453292519943295769236907684886
#define RAD_TO_DEG 57.295779513082320876798154814105
#define EULER 2.718281828459045235360287471352

#define DEC 10
#define HEX 16
#define OCT 8
#define BIN 2

#define radians(deg) ((deg) * DEG_TO_RAD)
#define degrees(rad) ((rad) * RAD_TO_DEG)
#define sq(x) ((x) * (x))
#define lowByte(w) ((uint8_t)((w) & 0xff))
#define highByte(w) ((uint8_t)((w) >> 8))
#define bitRead(value, bit) (((value) >> (bit)) & 0x01)
#define bitSet(value, bit) ((value) |= (1UL << (bit)))
#define bitClear(value, bit) ((value) &= ~(1UL << (bit)))
#define bitWrite(value, bit, bitvalue) ((bitvalue) ? bitSet(value, bit) : bitClear(value, bit))
#define bit(b) (1UL << (b))

#ifdef __cplusplus
template <class T, class L>
constexpr auto min(const T &a, const L &b) -> decltype((b < a) ? b : a) { return (b < a) ? b : a; }
template <class T, class L>
constexpr auto max(const T &a, const L &b) -> decltype((b < a) ? b : a) { return (a < b) ? b : a; }
template <class T, class L, class H>
constexpr T constrain(const T &x, const L &lo, const H &hi) { return x < lo ? lo : (x > hi ? hi : x); }
#endif

long map(long x, long in_min, long in_max, long out_min, long out_max);

// Time (virtual simulation time).
unsigned long millis(void);
unsigned long micros(void);
void delay(unsigned long ms);
void delayMicroseconds(unsigned int us);
void yield(void);

// Pins. Analog channels 0..31 are the grayscale sensors (docs/robot-api.md §2.6).
void pinMode(uint32_t pin, uint32_t mode);
void digitalWrite(uint32_t pin, uint32_t value);
int digitalRead(uint32_t pin);
int analogRead(uint32_t pin);
void analogWrite(uint32_t pin, int value);
void analogReadResolution(int bits);

static const uint8_t A0 = 0, A1 = 1, A2 = 2, A3 = 3, A4 = 4, A5 = 5, A6 = 6, A7 = 7;
static const uint8_t A8 = 8, A9 = 9, A10 = 10, A11 = 11, A12 = 12, A13 = 13, A14 = 14, A15 = 15;
static const uint8_t A16 = 16, A17 = 17, A18 = 18, A19 = 19, A20 = 20, A21 = 21, A22 = 22, A23 = 23;
static const uint8_t A24 = 24, A25 = 25, A26 = 26, A27 = 27, A28 = 28, A29 = 29, A30 = 30, A31 = 31;

// Random numbers (deterministic: same sequence every run unless randomSeed() is called).
long random(long howbig);
long random(long howsmall, long howbig);
void randomSeed(unsigned long seed);

void setup(void);
void loop(void);

#ifdef __cplusplus

class __FlashStringHelper;
#define F(string_literal) (reinterpret_cast<const __FlashStringHelper *>(string_literal))

class String;
class Print;

class Printable {
  public:
    virtual ~Printable() {}
    virtual size_t printTo(Print &p) const = 0;
};

class Print {
  public:
    virtual ~Print() {}
    virtual size_t write(uint8_t c) = 0;
    virtual size_t write(const uint8_t *buffer, size_t size);
    size_t write(const char *str) { return str ? write((const uint8_t *)str, strlen(str)) : 0; }
    size_t write(const char *buffer, size_t size) { return write((const uint8_t *)buffer, size); }

    size_t print(const __FlashStringHelper *s);
    size_t print(const String &s);
    size_t print(const char s[]);
    size_t print(char c);
    size_t print(unsigned char n, int base = DEC);
    size_t print(int n, int base = DEC);
    size_t print(unsigned int n, int base = DEC);
    size_t print(long n, int base = DEC);
    size_t print(unsigned long n, int base = DEC);
    size_t print(long long n, int base = DEC);
    size_t print(unsigned long long n, int base = DEC);
    size_t print(double n, int digits = 2);
    size_t print(const Printable &p);

    size_t println(void);
    template <typename T> size_t println(const T &v) { size_t n = print(v); return n + println(); }
    template <typename T> size_t println(const T &v, int fmt) { size_t n = print(v, fmt); return n + println(); }

  private:
    size_t printNumber(unsigned long long n, uint8_t base);
};

class String {
  public:
    String(const char *cstr = "");
    String(const String &str);
    String(String &&str);
    String(const __FlashStringHelper *str);
    explicit String(char c);
    explicit String(unsigned char value, unsigned char base = 10);
    explicit String(int value, unsigned char base = 10);
    explicit String(unsigned int value, unsigned char base = 10);
    explicit String(long value, unsigned char base = 10);
    explicit String(unsigned long value, unsigned char base = 10);
    explicit String(float value, unsigned char decimalPlaces = 2);
    explicit String(double value, unsigned char decimalPlaces = 2);
    ~String();

    String &operator=(const String &rhs);
    String &operator=(String &&rhs);
    String &operator=(const char *cstr);

    bool concat(const String &str);
    bool concat(const char *cstr);
    bool concat(char c);
    bool concat(int n);
    bool concat(unsigned int n);
    bool concat(long n);
    bool concat(unsigned long n);
    bool concat(double n);
    template <typename T> String &operator+=(const T &rhs) { concat(rhs); return *this; }

    unsigned int length() const { return len_; }
    const char *c_str() const { return buf_; }
    char charAt(unsigned int index) const { return index < len_ ? buf_[index] : 0; }
    void setCharAt(unsigned int index, char c) { if (index < len_) buf_[index] = c; }
    char operator[](unsigned int index) const { return charAt(index); }
    char &operator[](unsigned int index);

    int compareTo(const String &s) const { return strcmp(buf_, s.buf_); }
    bool equals(const String &s) const { return len_ == s.len_ && strcmp(buf_, s.buf_) == 0; }
    bool equals(const char *s) const { return strcmp(buf_, s ? s : "") == 0; }
    bool equalsIgnoreCase(const String &s) const;
    bool operator==(const String &s) const { return equals(s); }
    bool operator==(const char *s) const { return equals(s); }
    bool operator!=(const String &s) const { return !equals(s); }
    bool operator!=(const char *s) const { return !equals(s); }
    bool operator<(const String &s) const { return compareTo(s) < 0; }
    bool startsWith(const String &prefix) const;
    bool endsWith(const String &suffix) const;

    int indexOf(char c, unsigned int from = 0) const;
    int indexOf(const String &s, unsigned int from = 0) const;
    int lastIndexOf(char c) const;
    String substring(unsigned int from) const { return substring(from, len_); }
    String substring(unsigned int from, unsigned int to) const;

    void replace(char find, char replace);
    void remove(unsigned int index) { remove(index, len_ > index ? len_ - index : 0); }
    void remove(unsigned int index, unsigned int count);
    void toLowerCase();
    void toUpperCase();
    void trim();

    long toInt() const { return atol(buf_); }
    float toFloat() const { return (float)atof(buf_); }
    double toDouble() const { return atof(buf_); }

  private:
    char *buf_;
    unsigned int len_;
    unsigned int cap_;
    bool reserve(unsigned int size);
    void assign(const char *cstr, unsigned int length);
};

String operator+(const String &lhs, const String &rhs);
String operator+(const String &lhs, const char *rhs);
String operator+(const char *lhs, const String &rhs);
String operator+(const String &lhs, char rhs);
String operator+(const String &lhs, int rhs);
String operator+(const String &lhs, long rhs);
String operator+(const String &lhs, unsigned long rhs);
String operator+(const String &lhs, double rhs);

/** The simulator's serial console (one per robot, shown in the UI). */
class HardwareSerial : public Print {
  public:
    void begin(unsigned long baud) { (void)baud; }
    void begin(unsigned long baud, uint8_t config) { (void)baud; (void)config; }
    void end() {}
    int available() { return 0; }
    int read() { return -1; }
    int peek() { return -1; }
    int availableForWrite() { return 64; }
    void flush() {}
    size_t write(uint8_t c) override;
    size_t write(const uint8_t *buffer, size_t size) override;
    using Print::write;
    explicit operator bool() { return true; }
};

extern HardwareSerial Serial;

#endif // __cplusplus
