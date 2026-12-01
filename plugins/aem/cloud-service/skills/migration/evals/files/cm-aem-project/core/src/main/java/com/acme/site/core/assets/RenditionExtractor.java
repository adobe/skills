package com.acme.site.core.assets;

import java.io.File;
import java.io.IOException;

/** Writes a rendition of a DAM asset to the work directory before it is uploaded again. */
public class RenditionExtractor {

    private static final String SUFFIX = ".png";

    public File targetFor(File workDir, String assetName) {
        return new File(workDir, assetName);
    }

    public File scratchFile(String assetName) throws IOException {
        return File.createTempFile(assetName, SUFFIX);
    }

    public File markerFile(File workDir) {
        return new File(workDir, "extract.marker");
    }
}
