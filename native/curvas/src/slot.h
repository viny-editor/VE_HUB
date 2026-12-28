// Troca um ponteiro numa tabela de dados (vtable) e devolve a página à proteção original.
// Não altera código executável.
#pragma once
#include <mach/mach.h>
#include <mach/mach_vm.h>
#include <cstdint>

inline bool writeSlot(void** slot, void* value) {
    mach_vm_address_t page = reinterpret_cast<mach_vm_address_t>(slot) & ~static_cast<mach_vm_address_t>(vm_page_size - 1);
    mach_vm_address_t region = page;
    mach_vm_size_t size = 0;
    vm_region_basic_info_data_64_t info;
    mach_msg_type_number_t n = VM_REGION_BASIC_INFO_COUNT_64;
    mach_port_t object = MACH_PORT_NULL;
    if (mach_vm_region(mach_task_self(), &region, &size, VM_REGION_BASIC_INFO_64,
                       reinterpret_cast<vm_region_info_t>(&info), &n, &object) != KERN_SUCCESS || region > page)
        return false;
    const bool writable = info.protection & VM_PROT_WRITE;
    if (!writable && mach_vm_protect(mach_task_self(), page, vm_page_size, FALSE,
                                     VM_PROT_READ | VM_PROT_WRITE | VM_PROT_COPY) != KERN_SUCCESS)
        return false;
    __atomic_store_n(slot, value, __ATOMIC_SEQ_CST);
    if (!writable) mach_vm_protect(mach_task_self(), page, vm_page_size, FALSE, info.protection);
    return true;
}
