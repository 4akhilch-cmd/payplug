# PayPlug demo video script

- **Format:** 1920 × 1080, 30 fps, MP4 (H.264 and AAC), English narration with subtitles, no music
- **Length:** 2:12
- After three opening pictures, every scene is a recording of the running product. Scenes that are clearly sped up carry a speed label.

| Time | Narration and subtitles                                               |
| ---- | --------------------------------------------------------------------- |
| 0:00 | You pay twenty rupees for a washing machine.                          |
| 0:03 | It stops halfway, and your money is gone.                             |
| 0:07 | PayPlug is a small box between the socket and the machine.            |
| 0:11 | You pay by UPI, and the machine turns on.                             |
| 0:14 | If it stops early, the unused money comes back by itself.             |
| 0:19 | Here is a wash of forty minutes for twenty rupees.                    |
| 0:22 | The drum fills up as the minutes are used.                            |
| 0:25 | At minute thirty-two, someone pulls the plug.                         |
| 0:28 | PayPlug waits a little, in case it is only a pause.                   |
| 0:33 | Thirty-two minutes were used, so the owner keeps sixteen rupees.      |
| 0:37 | Eight were not, so four rupees come back.                             |
| 0:41 | How does it know? It measures the electricity the machine uses.       |
| 0:46 | This is the real code for the box, running in an ESP32 simulator.     |
| 0:50 | While the motor runs, the minutes count.                              |
| 0:54 | Now the motor has stopped.                                            |
| 0:56 | The box waits twelve wash minutes, because washers pause to soak.     |
| 1:01 | It never restarted, so the wash ends.                                 |
| 1:03 | Seventeen minutes were used, and eleven rupees fifty come back.       |
| 1:09 | It also works for dryers and two-wheeler chargers.                    |
| 1:13 | This thirty-rupee dryer is unplugged halfway,                         |
| 1:16 | so fifteen rupees come back.                                          |
| 1:21 | What if someone tries to cheat?                                       |
| 1:23 | A fake unlock message is rejected.                                    |
| 1:26 | If the motor jams, the box switches it off                            |
| 1:29 | and the rest is refunded.                                             |
| 1:32 | If the power goes out,                                                |
| 1:33 | you pay only for the minutes already recorded.                        |
| 1:38 | Every refund is saved in a record.                                    |
| 1:40 | If someone secretly changes an old one, PayPlug catches it.           |
| 1:46 | We also tested it on real power data from a washing machine in Delhi. |
| 1:51 | It followed twenty-one of twenty-four runs to the end.                |
| 1:54 | It ended three too early, and we show them.                           |
| 1:57 | The payments here are a test, so no real money moves.                 |
| 2:01 | The code is real, but we have not used a physical box yet.            |
| 2:06 | PayPlug. Pay for the wash, not the button press.                      |
