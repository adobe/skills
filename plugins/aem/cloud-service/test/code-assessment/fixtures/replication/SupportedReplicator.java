package com.example.replication;

import com.day.cq.replication.Replicator;
import com.day.cq.replication.ReplicationActionType;
import javax.jcr.Session;

public class SupportedReplicator {
    private Replicator replicator;

    public void activate(Session session, String path) throws Exception {
        // CQ Replicator is the documented Cloud Service publishing API — must NOT be flagged.
        replicator.replicate(session, ReplicationActionType.ACTIVATE, path);
    }
}
