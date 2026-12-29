// Runs the separation away from the sound thread. "same" passes sound through, to test timing alone.
let engine;
self.onmessage = async ({ data }) => {
  try {
    if (data.init) {
      const { model = "same" } = data.init;
      engine = await (model === "same" ? same(data.init) : (await import("./models.js")).load(data.init));
      postMessage({ delay: engine.delay, info: engine.info });
    }
    if (data.pipe) {
      const pipe = data.pipe;
      engine.send = (start, left, right) => pipe.postMessage({ start, left, right }, [left.buffer, right.buffer]);
      pipe.onmessage = ({ data }) => engine.push(data).catch((error) => postMessage({ error: String(error?.stack || error) }));
    }
  } catch (error) {
    postMessage({ error: String(error?.stack || error) });
  }
};
async function same({ delay = 3 }) {
  return { delay, info: "no separation", async push({ start, left, right }) { this.send(start, left, right); } };
}
