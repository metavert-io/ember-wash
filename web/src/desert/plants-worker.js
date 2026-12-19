// Builds desert plants off the main thread with Daedala's builder (the desertplant op's own code): a message
// { id, species, opts } is answered with { id, P, N, T, A0, A1, UV } (typed arrays, transferred): A0 = part, mat, kind, sway;
// A1 = along, crest, tone, 0 per point.
import { buildPlant } from 'daedala/desert';

self.onmessage = ({ data: { id, species, opts } }) => {
  try {
    const { mesh } = buildPlant(species, opts), n = mesh.n;
    const P = Float32Array.from(mesh.P), N = mesh.normals(), T = Uint32Array.from(mesh.T);
    const A0 = new Float32Array(n * 4), A1 = new Float32Array(n * 4), UV = new Float32Array(n * 2), A = mesh.A;
    for (let i = 0; i < n; i++) {
      A0[i * 4] = A.part[i]; A0[i * 4 + 1] = A.mat[i]; A0[i * 4 + 2] = A.kind[i]; A0[i * 4 + 3] = A.sway[i];
      A1[i * 4] = A.along[i]; A1[i * 4 + 1] = A.crest[i]; A1[i * 4 + 2] = A.tone[i];
      UV[i * 2] = A.u[i]; UV[i * 2 + 1] = A.v[i];
    }
    self.postMessage({ id, P, N, T, A0, A1, UV }, [P.buffer, N.buffer, T.buffer, A0.buffer, A1.buffer, UV.buffer]);
  } catch (e) { self.postMessage({ id, error: String(e?.stack ?? e) }); }
};
