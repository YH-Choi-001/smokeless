// arduino.cpp - Arduino core subset implemented on the simulator's host ABI.
#include <Arduino.h>
#include <robot_host.h>

// ---- Time --------------------------------------------------------------------------------

unsigned long millis(void) { return (unsigned long)(uint32_t)(uint64_t)(rcj_time_us() / 1000.0); }
unsigned long micros(void) { return (unsigned long)(uint32_t)(uint64_t)rcj_time_us(); }
void delay(unsigned long ms) { rcj_advance((double)ms * 1000.0); }
void delayMicroseconds(unsigned int us) { rcj_advance((double)us); }
void yield(void) { rcj_advance(1); }

// ---- Pins --------------------------------------------------------------------------------

void pinMode(uint32_t, uint32_t) { rcj_advance(1); }
void digitalWrite(uint32_t, uint32_t) { rcj_advance(1); }
int digitalRead(uint32_t) {
    rcj_advance(1);
    return LOW;
}
void analogWrite(uint32_t, int) { rcj_advance(1); }
void analogReadResolution(int) {} // fixed at 10 bits (owner spec)
int analogRead(uint32_t pin) {
    if (pin > 31) return 0;
    return (int)rcj_sensor(RCJ_SENSOR_ANALOG, (int32_t)pin);
}

long map(long x, long in_min, long in_max, long out_min, long out_max) {
    if (in_max == in_min) return out_min;
    return (x - in_min) * (out_max - out_min) / (in_max - in_min) + out_min;
}

// ---- Random (xorshift32; deterministic default seed) ---------------------------------------

static uint32_t rng_state = 2463534242u;

static uint32_t next_random(void) {
    uint32_t x = rng_state;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    rng_state = x;
    return x;
}

void randomSeed(unsigned long seed) {
    if (seed != 0) rng_state = (uint32_t)seed;
}
long random(long howbig) {
    if (howbig <= 0) return 0;
    return (long)(next_random() % (uint32_t)howbig);
}
long random(long howsmall, long howbig) {
    if (howsmall >= howbig) return howsmall;
    return random(howbig - howsmall) + howsmall;
}

// ---- Print -------------------------------------------------------------------------------

size_t Print::write(const uint8_t *buffer, size_t size) {
    size_t n = 0;
    while (size--) n += write(*buffer++);
    return n;
}

size_t Print::print(const __FlashStringHelper *s) { return write(reinterpret_cast<const char *>(s)); }
size_t Print::print(const String &s) { return write(s.c_str(), s.length()); }
size_t Print::print(const char s[]) { return write(s); }
size_t Print::print(char c) { return write((uint8_t)c); }
size_t Print::print(unsigned char n, int base) { return print((unsigned long)n, base); }
size_t Print::print(int n, int base) { return print((long)n, base); }
size_t Print::print(unsigned int n, int base) { return print((unsigned long)n, base); }
size_t Print::print(long n, int base) { return print((long long)n, base); }
size_t Print::print(unsigned long n, int base) { return print((unsigned long long)n, base); }
size_t Print::print(long long n, int base) {
    if (base == 0) return write((uint8_t)n);
    if (base == 10 && n < 0) return write('-') + printNumber((unsigned long long)(-n), 10);
    return printNumber((unsigned long long)n, (uint8_t)base);
}
size_t Print::print(unsigned long long n, int base) {
    if (base == 0) return write((uint8_t)n);
    return printNumber(n, (uint8_t)base);
}
size_t Print::print(const Printable &p) { return p.printTo(*this); }
size_t Print::println(void) { return write("\r\n"); }

size_t Print::printNumber(unsigned long long n, uint8_t base) {
    char buf[8 * sizeof(n) + 1];
    char *str = &buf[sizeof(buf) - 1];
    *str = '\0';
    if (base < 2) base = 10;
    do {
        char c = (char)(n % base);
        n /= base;
        *--str = c < 10 ? c + '0' : c + 'A' - 10;
    } while (n);
    return write(str);
}

size_t Print::print(double number, int digits) {
    if (isnan(number)) return write("nan");
    if (isinf(number)) return write("inf");
    if (number > 4294967040.0 || number < -4294967040.0) return write("ovf");
    size_t n = 0;
    if (number < 0.0) {
        n += write('-');
        number = -number;
    }
    double rounding = 0.5;
    for (int i = 0; i < digits; ++i) rounding /= 10.0;
    number += rounding;
    unsigned long long int_part = (unsigned long long)number;
    double remainder = number - (double)int_part;
    n += printNumber(int_part, 10);
    if (digits > 0) n += write('.');
    while (digits-- > 0) {
        remainder *= 10.0;
        unsigned int d = (unsigned int)remainder;
        n += write((uint8_t)('0' + d));
        remainder -= d;
    }
    return n;
}

// ---- Serial ------------------------------------------------------------------------------

HardwareSerial Serial;

size_t HardwareSerial::write(uint8_t c) {
    rcj_serial_write(&c, 1);
    return 1;
}
size_t HardwareSerial::write(const uint8_t *buffer, size_t size) {
    rcj_serial_write(buffer, (int32_t)size);
    return size;
}

// ---- String ------------------------------------------------------------------------------

static char empty_string[1] = {0};

bool String::reserve(unsigned int size) {
    if (cap_ >= size && buf_ != empty_string) return true;
    char *next = (char *)(buf_ == empty_string ? malloc(size + 1) : realloc(buf_, size + 1));
    if (!next) return false;
    if (buf_ == empty_string) next[0] = 0;
    buf_ = next;
    cap_ = size;
    return true;
}

void String::assign(const char *cstr, unsigned int length) {
    if (!reserve(length)) return;
    memmove(buf_, cstr, length);
    buf_[length] = 0;
    len_ = length;
}

String::String(const char *cstr) : buf_(empty_string), len_(0), cap_(0) {
    if (cstr) assign(cstr, (unsigned int)strlen(cstr));
}
String::String(const String &s) : buf_(empty_string), len_(0), cap_(0) { assign(s.buf_, s.len_); }
String::String(String &&s) : buf_(s.buf_), len_(s.len_), cap_(s.cap_) {
    s.buf_ = empty_string;
    s.len_ = s.cap_ = 0;
}
String::String(const __FlashStringHelper *s) : String(reinterpret_cast<const char *>(s)) {}
String::String(char c) : buf_(empty_string), len_(0), cap_(0) { assign(&c, 1); }

namespace {
class StringPrinter : public Print {
  public:
    explicit StringPrinter(String &out) : out_(out) {}
    size_t write(uint8_t c) override {
        out_.concat((char)c);
        return 1;
    }

  private:
    String &out_;
};
} // namespace

String::String(unsigned char v, unsigned char base) : String() { StringPrinter(*this).print((unsigned long)v, base); }
String::String(int v, unsigned char base) : String() { StringPrinter(*this).print((long)v, base); }
String::String(unsigned int v, unsigned char base) : String() { StringPrinter(*this).print((unsigned long)v, base); }
String::String(long v, unsigned char base) : String() { StringPrinter(*this).print(v, base); }
String::String(unsigned long v, unsigned char base) : String() { StringPrinter(*this).print(v, base); }
String::String(float v, unsigned char places) : String() { StringPrinter(*this).print((double)v, places); }
String::String(double v, unsigned char places) : String() { StringPrinter(*this).print(v, places); }

String::~String() {
    if (buf_ != empty_string) free(buf_);
}

String &String::operator=(const String &rhs) {
    if (this != &rhs) assign(rhs.buf_, rhs.len_);
    return *this;
}
String &String::operator=(String &&rhs) {
    if (this != &rhs) {
        if (buf_ != empty_string) free(buf_);
        buf_ = rhs.buf_;
        len_ = rhs.len_;
        cap_ = rhs.cap_;
        rhs.buf_ = empty_string;
        rhs.len_ = rhs.cap_ = 0;
    }
    return *this;
}
String &String::operator=(const char *cstr) {
    assign(cstr ? cstr : "", cstr ? (unsigned int)strlen(cstr) : 0);
    return *this;
}

bool String::concat(const char *cstr) {
    if (!cstr) return false;
    unsigned int add = (unsigned int)strlen(cstr);
    if (!reserve(len_ + add)) return false;
    memcpy(buf_ + len_, cstr, add + 1);
    len_ += add;
    return true;
}
bool String::concat(const String &s) {
    if (!reserve(len_ + s.len_)) return false;
    memcpy(buf_ + len_, s.buf_, s.len_ + 1);
    len_ += s.len_;
    return true;
}
bool String::concat(char c) {
    char tmp[2] = {c, 0};
    return concat(tmp);
}
bool String::concat(int n) { return concat(String(n)); }
bool String::concat(unsigned int n) { return concat(String(n)); }
bool String::concat(long n) { return concat(String(n)); }
bool String::concat(unsigned long n) { return concat(String(n)); }
bool String::concat(double n) { return concat(String(n)); }

char &String::operator[](unsigned int index) {
    static char dummy;
    if (index >= len_) {
        dummy = 0;
        return dummy;
    }
    return buf_[index];
}

bool String::equalsIgnoreCase(const String &s) const {
    if (len_ != s.len_) return false;
    for (unsigned int i = 0; i < len_; i++) {
        char a = buf_[i], b = s.buf_[i];
        if (a >= 'A' && a <= 'Z') a += 32;
        if (b >= 'A' && b <= 'Z') b += 32;
        if (a != b) return false;
    }
    return true;
}
bool String::startsWith(const String &p) const { return p.len_ <= len_ && strncmp(buf_, p.buf_, p.len_) == 0; }
bool String::endsWith(const String &s) const {
    return s.len_ <= len_ && strcmp(buf_ + len_ - s.len_, s.buf_) == 0;
}

int String::indexOf(char c, unsigned int from) const {
    if (from >= len_) return -1;
    const char *p = strchr(buf_ + from, c);
    return p ? (int)(p - buf_) : -1;
}
int String::indexOf(const String &s, unsigned int from) const {
    if (from > len_) return -1;
    const char *p = strstr(buf_ + from, s.buf_);
    return p ? (int)(p - buf_) : -1;
}
int String::lastIndexOf(char c) const {
    const char *p = strrchr(buf_, c);
    return p ? (int)(p - buf_) : -1;
}
String String::substring(unsigned int from, unsigned int to) const {
    if (from > to) {
        unsigned int t = from;
        from = to;
        to = t;
    }
    if (from >= len_) return String();
    if (to > len_) to = len_;
    String out;
    out.assign(buf_ + from, to - from);
    return out;
}
void String::replace(char find, char rep) {
    for (unsigned int i = 0; i < len_; i++)
        if (buf_[i] == find) buf_[i] = rep;
}
void String::remove(unsigned int index, unsigned int count) {
    if (index >= len_ || count == 0) return;
    if (count > len_ - index) count = len_ - index;
    memmove(buf_ + index, buf_ + index + count, len_ - index - count + 1);
    len_ -= count;
}
void String::toLowerCase() {
    for (unsigned int i = 0; i < len_; i++)
        if (buf_[i] >= 'A' && buf_[i] <= 'Z') buf_[i] += 32;
}
void String::toUpperCase() {
    for (unsigned int i = 0; i < len_; i++)
        if (buf_[i] >= 'a' && buf_[i] <= 'z') buf_[i] -= 32;
}
void String::trim() {
    unsigned int start = 0;
    while (start < len_ && (buf_[start] == ' ' || buf_[start] == '\t' || buf_[start] == '\r' || buf_[start] == '\n')) start++;
    unsigned int end = len_;
    while (end > start && (buf_[end - 1] == ' ' || buf_[end - 1] == '\t' || buf_[end - 1] == '\r' || buf_[end - 1] == '\n')) end--;
    String t = substring(start, end);
    *this = static_cast<String &&>(t);
}

String operator+(const String &l, const String &r) { String s(l); s.concat(r); return s; }
String operator+(const String &l, const char *r) { String s(l); s.concat(r); return s; }
String operator+(const char *l, const String &r) { String s(l); s.concat(r); return s; }
String operator+(const String &l, char r) { String s(l); s.concat(r); return s; }
String operator+(const String &l, int r) { String s(l); s.concat(r); return s; }
String operator+(const String &l, long r) { String s(l); s.concat(r); return s; }
String operator+(const String &l, unsigned long r) { String s(l); s.concat(r); return s; }
String operator+(const String &l, double r) { String s(l); s.concat(r); return s; }
