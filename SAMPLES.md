# Sample sources

These examples are local media files. Each link opens the original record with author information. Videos are short silent H.264 excerpts, stills are resized JPEGs or extracted video frames, and images are served alongside the tools. Adapted assets retain the license in their row.

| Sample | Source and author | License |
| --- | --- | --- |
| Calligraphy | [Handwriting Minuscule Alphabet](https://commons.wikimedia.org/wiki/File:Handwriting_Minuscule_Alphabet.webm) by Peter Unbehauen | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| San Francisco buses | [Street traffic](https://commons.wikimedia.org/wiki/File:Street_traffic.webm) by YouTube Editor | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| Ljubljana street, cyclists and comparison frames | [Traffic on Slovenska street](https://commons.wikimedia.org/wiki/File:Traffic_on_Slovenska_street.webm) by Sounds of Changes | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| Golden Gate Bridge | [Traffic on bridge at night](https://commons.wikimedia.org/wiki/File:Traffic_on_bridge_at_night.webm) by YouTube Editor | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| Handwritten manuscript | [Gettysburg Address, Bliss copy](https://commons.wikimedia.org/wiki/File:Blisscopy-1.jpg) by Abraham Lincoln | Public domain |
| Photographed voucher | [Receipt](https://commons.wikimedia.org/wiki/File:Receipt.jpg) by Deavmi | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| Mountain and lake | [Mountain](https://images.unsplash.com/photo-1464822759023-fed622ff2c3b) and [lake](https://images.unsplash.com/photo-1470770841072-f978cf4d019e) from Unsplash | [Unsplash license](https://unsplash.com/license) |

The scene detector reel joins San Francisco, the Golden Gate Bridge and Ljubljana in that order. The two cuts are intentional. The pen sample has a manually selected starting position and the tracking algorithm computes the entire trajectory. The scanner and ink extractor use the same automatic processing for samples and uploads. The reassembly sample digitally cuts a photograph into eight rectangular fragments, shuffles and rotates them, and passes the resulting pixels to the solver.


### Hidden handwriting

The masked recording in [pen-motion.mp4](dist/samples/pen-motion.mp4) comes from [The Unwritten Benchmark](https://riri-y.github.io/unwritten-benchmark/) by Garima Arya Yadav, Nilay Yilmaz and Yezhou Yang (CVPR Findings 2026), via the [public PenReader sample](https://github.com/nedwalsch/penreader/blob/main/samples/unwritten-why.webm). It was cropped to the upper 840 pixels, resized to 720 × 560 and encoded at 30 fps without sound. Only the sample footage was used. See the [MIT notice](dist/samples/pen-motion-license.txt) and [dataset card](https://huggingface.co/datasets/RiRi-y/unwritten-benchmark).
