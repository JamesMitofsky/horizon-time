// Draws the face as the watch would at `<at> <latitude> <longitude>` in the TZ
// environment variable's time, as a PBM image on stdout, for
// scripts/preview.sh. With no crossings there that day it shows the clock
// alone, as the watch does.
#include <Face.h>

#include <cstdio>
#include <cstdlib>
#include <ctime>

int main(int argc, char** argv) {
  if (argc != 4) return 2;
  FaceContent content{atoll(argv[1]), {}, horizon::at(atoll(argv[1]), atof(argv[2]), atof(argv[3]))};
  const time_t seconds = content.now / 1000;
  localtime_r(&seconds, &content.local);
  GFXcanvas1 canvas(200, 200);
  drawFace(canvas, content);
  // A set bit is white on the watch and black in a PBM.
  printf("P4\n200 200\n");
  for (int i = 0; i < 200 * 200 / 8; i++) putchar(canvas.getBuffer()[i] ^ 0xFF);
}
