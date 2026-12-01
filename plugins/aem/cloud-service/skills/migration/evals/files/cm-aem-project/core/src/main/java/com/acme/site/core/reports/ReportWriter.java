package com.acme.site.core.reports;

import java.io.FileWriter;
import java.io.IOException;
import java.io.Writer;
import java.util.List;

/** Writes the nightly link-check report. */
public class ReportWriter {

    public void write(String outputDir, List<String> lines) throws IOException {
        try (Writer out = new FileWriter(outputDir + "/link-report.csv")) {
            for (String line : lines) {
                out.write(line);
                out.write('\n');
            }
        }
    }
}
