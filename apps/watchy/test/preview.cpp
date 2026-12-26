// Draws the face as the watch would at `<at> <latitude> <longitude> <hour>
// <minute>`, as a PBM image on stdout, for scripts/preview.sh. Without a
// latitude the sun crosses at, it shows the clock alone, as the watch does.
#include <Face.h>

#include <cstdio>
#include <cstdlib>

int main(int argc, char** argv) {
  if (argc != 6) return 2;
  FaceContent content{std::nullopt, atoi(argv[4]), atoi(argv[5])};
  if (const auto pair = horizon::at(atoll(argv[1]), atof(argv[2]), atof(argv[3]))) content.reading = pair->reading;
  GFXcanvas1 canvas(200, 200);
  drawFace(canvas, content);
  // A set bit is white on the watch and black in a PBM.
  printf("P4\n200 200\n");
  for (int i = 0; i < 200 * 200 / 8; i++) putchar(canvas.getBuffer()[i] ^ 0xFF);
}
