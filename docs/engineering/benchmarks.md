# Engine benchmarks

`npm run -s bench` (`scripts/engineering/bench.js`) times the rules on three synthetic centers, one
job at a time, and prints one JSON line per measure. Each time is the middle of three runs.

- **Cold:** a data set the rules haven't seen (the rules themselves already loaded and warmed by one run first), as when a screen first shows new records.
- **Warm:** the same data set asked again. The screens keep an answer per data set until it changes.

| Center | Rooms | People | Each day of December |
| --- | --- | --- | --- |
| small | 6 | 14 | 3 people out, a float covers one (where there are floats) |
| medium | 30 | 95 | as above |
| large | 60 | 140 | as above |

Run it on a quiet machine. On the shared development Mac, run nothing else heavy at the same time.

## Results

Milliseconds, the middle of three runs; Node 26 in Jest's page, on the development Mac.

| Measure | small | medium | large | Ticket |
| --- | --- | --- | --- | --- |
| Hours for a 31-day pay period, cold | 58 | 345 | 548 | T1 baseline |
| Hours for a 31-day pay period, warm | 0.2 | 0.9 | 0.9 | T1 baseline |
| Every teacher's usual hours on a day, cold | 2.7 | 105 | 237 | T1 baseline |
| Every teacher's usual hours on a day, warm | 0.1 | 0.2 | 0.3 | T1 baseline |
| Every teacher's usual hours on a day, cold | 0.6 | 3.1 | 4.4 | T8a: one question for everyone |
| Every teacher's usual hours on a day, warm | 0.1 | 0.3 | 0.4 | T8a |
| Hours for a 31-day pay period, cold | 58 | 348 | 551 | T8a (unchanged; T8b next) |

- Rules WebAssembly (`kvellRules.resource`): 434,757 bytes (T1 baseline); 435,440 with T4's lost
  breaks; 437,242 with T8a's question for everyone (+0.6% in all).
- Peak memory of the whole benchmark run, Jest included, measured from outside with
  `/usr/bin/time -l npm run -s bench` (maximum resident set size): about 270 MB (T1 baseline); about
  268 MB with T8a.
