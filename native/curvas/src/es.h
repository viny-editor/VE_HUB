// Interface mínima de uma biblioteca ExternalObject do ExtendScript.
#pragma once
#include <cstdlib>
#include <cstring>
#include <string>

#define ES_API extern "C" __attribute__((visibility("default")))

struct TaggedData {
    union {
        long intval;
        double fltval;
        char* string;
        void* hObject;
    } data;
    long type;
    long filler;
};

enum { kTypeUndefined = 0, kTypeBool = 2, kTypeDouble = 3, kTypeString = 4, kTypeInteger = 123 };
enum { kESErrOK = 0, kESErrBadArgumentList = 20 };

inline long retString(TaggedData* out, const std::string& s) {
    out->type = kTypeString;
    out->data.string = strdup(s.c_str());   // o ExtendScript libera com ESFreeMem
    return kESErrOK;
}
