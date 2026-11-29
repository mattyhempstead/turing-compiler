export const examples = [
  { name: 'Sum to n', file: 'sum_to_n.py', input: 4, source: `def main(n):
    total = 0
    while n > 0:
        total += n
        n -= 1
    return total` },
  { name: 'Absolute value', file: 'absolute_value.py', input: -4, source: `def main(n):
    if n < 0:
        result = -n
    else:
        result = n
    return result` },
  { name: 'Nested branches', file: 'nested_branches.py', input: 3, source: `def main(n):
    if n < 0:
        result = -1
    elif n == 0:
        result = 0
    else:
        if n < 5:
            result = 1
        else:
            result = 2
    return result` },
  { name: 'Fibonacci', file: 'fibonacci.py', input: 5, source: `def main(n):
    a = 0
    b = 1
    for i in range(n):
        following = a + b
        a = b
        b = following
    return a` },
  { name: 'Nested loops', file: 'nested_loops.py', input: 3, source: `def main(n):
    total = 0
    while n > 0:
        j = n
        while j > 0:
            total += 1
            j -= 1
        n -= 1
    return total` }
];
