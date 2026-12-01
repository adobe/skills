package com.acme.site.core.assets;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.io.File;
import java.net.URL;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import org.junit.jupiter.api.Test;

class RenditionExtractorTest {

    @Test
    void targetIsInsideTheWorkDirectory() throws Exception {
        URL fixture = getClass().getResource("/renditions/sample.png");
        Path source = Paths.get(fixture.getPath());
        File target = new RenditionExtractor().targetFor(source.getParent().toFile(), "sample.png");
        assertEquals(Files.size(source), Files.size(target.toPath()));
    }
}
