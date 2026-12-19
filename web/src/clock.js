// The story's clock. `t` is story time in seconds (t = 0: the campers begin the fire; T_END: the late embers), the time
// every layer is drawn at; the page moves it at `rate` story seconds per real second (the tour time-lapses between beats
// and slows on the ones that matter; explore sets it from the time-of-day slider). camp.clockAt(t) gives the time of day.
//   const clock = createClock(camp)
//   clock.t, clock.rate, clock.playing, clock.hours (local solar time), clock.tick(dt), clock.set(t), clock.setHours(h)
export function createClock(camp, { t = -1200, rate = 1 } = {}) {
  const st = { t, rate, playing: true };
  const T0 = camp.story.clock[0][0], T1 = camp.T_END + 30;
  return {
    get t() { return st.t; }, set t(v) { st.t = Math.max(T0, Math.min(T1, v)); },
    get rate() { return st.rate; }, set rate(v) { st.rate = v; },
    get playing() { return st.playing; }, set playing(v) { st.playing = !!v; },
    get hours() { return camp.clockAt(st.t); },
    get T_END() { return camp.T_END; },
    tick(dt) { if (st.playing) this.t = st.t + dt * st.rate; },
    set(v) { this.t = v; },
    setHours(h) { this.t = camp.storyAt(h); },
  };
}
