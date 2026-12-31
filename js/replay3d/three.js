// The one place the 3D library is loaded from. Every other file imports "./three.js".
// three.js r170 (0.170.0, released Nov 2024), pinned, from jsdelivr. The project's own site loads it from this same
// URL and allows exactly this one file in its security policy, so nothing else may ever be fetched from outside.
export * from "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js";
