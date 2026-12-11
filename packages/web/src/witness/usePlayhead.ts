/**
 * Video-time playhead driven by requestAnimationFrame. A run is a list of
 * segments (tween to a time over a wall duration, or hold); `play` runs at a
 * constant speed to the end. Playback is content, so it also runs under
 * reduced motion (it only moves marks along a flat plan).
 */
import { useCallback, useEffect, useRef, useState } from "react";

export interface Segment {
  to: number;
  ms: number;
}

const ease = (x: number): number => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);

export interface Playhead {
  t: number;
  playing: boolean;
  speed: number;
  seek: (t: number) => void;
  run: (from: number, segments: Segment[]) => void;
  play: () => void;
  pause: () => void;
  setSpeed: (s: number) => void;
}

export function usePlayhead(duration: number, initial = 0): Playhead {
  const [t, setT] = useState(initial);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(120);
  const raf = useRef(0);
  const tRef = useRef(initial);
  const speedRef = useRef(120);

  const stop = useCallback(() => {
    cancelAnimationFrame(raf.current);
    raf.current = 0;
    setPlaying(false);
  }, []);

  const set = useCallback(
    (v: number) => {
      const c = Math.max(0, Math.min(duration, v));
      tRef.current = c;
      setT(c);
    },
    [duration],
  );

  const seek = useCallback(
    (v: number) => {
      stop();
      set(v);
    },
    [set, stop],
  );

  const run = useCallback(
    (from: number, segments: Segment[]) => {
      stop();
      if (segments.length === 0) {
        set(segments.at(-1)?.to ?? from);
        return;
      }
      set(from);
      setPlaying(true);
      let i = 0;
      let start = from;
      let t0 = performance.now();
      const step = (now: number): void => {
        const seg = segments[i];
        if (!seg) {
          raf.current = 0;
          setPlaying(false);
          return;
        }
        const k = seg.ms <= 0 ? 1 : Math.min(1, (now - t0) / seg.ms);
        set(start + (seg.to - start) * ease(k));
        if (k >= 1) {
          i += 1;
          start = seg.to;
          t0 = now;
        }
        raf.current = requestAnimationFrame(step);
      };
      raf.current = requestAnimationFrame(step);
    },
    [set, stop],
  );

  const play = useCallback(() => {
    stop();
    if (tRef.current >= duration) set(0);
    setPlaying(true);
    let last = performance.now();
    const step = (now: number): void => {
      const next = tRef.current + (now - last) * speedRef.current;
      last = now;
      set(next);
      if (next >= duration) {
        raf.current = 0;
        setPlaying(false);
        return;
      }
      raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  }, [duration, set, stop]);

  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  return { t, playing, speed, seek, run, play, pause: stop, setSpeed };
}
