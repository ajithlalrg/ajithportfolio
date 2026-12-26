/**
 * Where a device that shows pictures in place of the 3D models is remembered, for as long as its tab stays open. The
 * next time the home page is laid out there it starts with the pictures, before the 3D has been looked into again: the
 * browser can then put the visitor back where they were (after Back, or a reload), which it does at once.
 */
export const flatKey = "mk-flat";
