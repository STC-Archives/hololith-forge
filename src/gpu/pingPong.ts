/** Capture the current pair when recording a GPU pass, then swap references.
 * Works with textures and storage buffers without copying their contents. */
export function pingPong<T>(create: (index: number) => T) {
  const pair = [create(0), create(1)];
  let index = 0;
  return {
    get read() { return pair[index]; },
    get write() { return pair[1 - index]; },
    swap() { index = 1 - index; },
  };
}
