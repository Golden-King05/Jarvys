// A small calculator. It reads the sum itself rather than handing it to the
// browser to run.
export function calculate(input: string): number | null {
  const text = input.replace(/×|x/gi, "*").replace(/÷/g, "/").replace(/−|–/g, "-").replace(/,/g, "").replace(/\s+/g, "");
  if (!text || text.length > 200) return null;
  let at = 0;
  const peek = () => text[at];
  const eat = (c: string) => (text[at] === c ? (at++, true) : false);

  // 15% on its own is 0.15; after + or − it means percent of what came before.
  function number(): { value: number; percent: boolean } | null {
    if (eat("-")) {
      const n = number();
      return n && { ...n, value: -n.value };
    }
    if (eat("+")) return number();
    let value: number;
    if (eat("(")) {
      const inner = sum();
      if (inner === null || !eat(")")) return null;
      value = inner;
    } else {
      const found = /^(\d+\.?\d*|\.\d+)/.exec(text.slice(at));
      if (!found) return null;
      at += found[0].length;
      value = Number(found[0]);
    }
    let percent = false;
    while (eat("%")) {
      value /= 100;
      percent = true;
    }
    return { value, percent };
  }

  function product(): { value: number; percent: boolean } | null {
    let left = number();
    while (left && (peek() === "*" || peek() === "/" || peek() === "(")) {
      const op = peek() === "(" ? "*" : text[at++];
      const right = number();
      if (!right) return null;
      left = { value: op === "*" ? left.value * right.value : left.value / right.value, percent: false };
    }
    return left;
  }

  function sum(): number | null {
    const first = product();
    if (!first) return null;
    let total = first.value;
    while (peek() === "+" || peek() === "-") {
      const op = text[at++];
      const next = product();
      if (!next) return null;
      const amount = next.percent ? total * next.value : next.value;
      total = op === "+" ? total + amount : total - amount;
    }
    return total;
  }

  const result = sum();
  return result !== null && at === text.length && Number.isFinite(result) ? result : null;
}

export const showNumber = (n: number) => (Math.abs(n) >= 1e15 || (n !== 0 && Math.abs(n) < 1e-7) ? n.toExponential(6) : String(Number(n.toFixed(8))));
