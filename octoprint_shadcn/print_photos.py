"""Pictures of finished prints in a folder, free of OctoPrint imports."""

from collections.abc import Iterable
from pathlib import Path

# Every JPEG file starts with these bytes. A camera's error page does not.
JPEG_START = b"\xff\xd8"
# Far more than a camera picture has, in case the address leads to an endless video.
MAX_PHOTO_BYTES = 20 * 1024 * 1024


class PrintPhotos:
    """Stores one JPEG picture per print, named after the print's number in the log."""

    def __init__(self, folder: Path) -> None:
        """Use the given folder and create it if it does not exist."""
        self._folder = folder
        folder.mkdir(parents=True, exist_ok=True)

    def get_path(self, print_id: int) -> Path:
        """Return where the picture of a print is, whether it exists or not."""
        return self._folder / f"{print_id}.jpg"

    def save(self, print_id: int, chunks: Iterable[bytes]) -> None:
        """Store a picture. Raise ValueError if the data is no usable JPEG picture."""
        data = bytearray()
        for chunk in chunks:
            data += chunk
            if len(data) > MAX_PHOTO_BYTES:
                raise ValueError("The camera sent too much data for a picture")
        if not data.startswith(JPEG_START):
            raise ValueError("The camera did not send a JPEG picture")
        path = self.get_path(print_id)
        # A power cut while writing must not leave half a picture behind.
        temporary = path.with_suffix(".tmp")
        temporary.write_bytes(data)
        temporary.replace(path)

    def delete(self, print_ids: Iterable[int]) -> None:
        """Delete the pictures of prints, as far as there are any."""
        for print_id in print_ids:
            self.get_path(print_id).unlink(missing_ok=True)
