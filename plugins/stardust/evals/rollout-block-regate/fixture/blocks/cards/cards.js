/**
 * cards — a row of product or story cards: picture, title link, one line of copy.
 *
 * @variants block: gray (grey band behind the row)
 */
export default function decorate(block) {
  block.querySelectorAll(':scope > div').forEach((row) => row.classList.add('card'));
}
