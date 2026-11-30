export const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
export const select = (id: string) => element<HTMLSelectElement>(id)
export const input = (id: string) => element<HTMLInputElement>(id)
export const button = (id: string) => element<HTMLButtonElement>(id)
