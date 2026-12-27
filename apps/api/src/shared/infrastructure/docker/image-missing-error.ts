/** An image that was built on a machine and is no longer there. */
export class ImageMissingError extends Error {
  constructor(image: string) {
    super(`The image ${image} is not on this server`);
    this.name = "ImageMissingError";
  }
}
