/** Scattered QR modules for Ink sections, about one in forty red. Never a scannable pattern, never behind body text. */
let seed = 42;
const random = () => {
  seed = (seed * 1103515245 + 12345) >>> 0;
  return (seed >>> 16) / 65536;
};

const modules = Array.from({ length: 90 }, (_, index) => {
  const size = 5 + random() * 13;
  const red = index % 40 === 17;
  return {
    width: size, height: size, left: `${random() * 100}%`, top: `${random() * 100}%`,
    opacity: (0.25 + random() * 0.75) * (red ? 0.9 : 0.14),
    backgroundColor: red ? "#E4002B" : "#FAF6F0",
  };
});

export function ModuleField() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {modules.map((style, index) => <i key={index} className="absolute rounded-[2px]" style={style} />)}
    </div>
  );
}
