import { useState } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { isDemo } from "../../src/data/live";
import { api } from "../../src/data/session";
import { reportReasons } from "../../src/domain/model";
import {
  Button,
  Card,
  Choices,
  Copy,
  Field,
  Header,
  Notice,
  Page,
} from "../../src/ui/kit";
import { useAction } from "../../src/ui/remote";
export default function Safety() {
  const { person, listing } = useLocalSearchParams<{
    person: string;
    listing?: string;
  }>();
  const router = useRouter();
  const action = useAction();
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [reported, setReported] = useState(false);
  const [confirm, setConfirm] = useState(false);
  return (
    <Page>
      <Header back title="Report or block" />
      <Card>
        <Copy kind="sub">Report a concern</Copy>
        <Copy>
          Tell us what happened. Leave out contact details and precise
          addresses.
          {!isDemo &&
            " A reviewer also sees this person’s profile, their room and the last 20 messages between you."}
        </Copy>
        {reported ? (
          <Notice
            body={
              isDemo
                ? "Demo report saved on this device."
                : "Your report was submitted."
            }
          />
        ) : (
          <>
            <Choices
              values={reportReasons}
              current={reason}
              onSelect={setReason}
            />
            <Field
              label="Details (optional)"
              value={notes}
              onChangeText={setNotes}
              maxLength={1000}
              multiline
            />
            <Button
              title="Submit report"
              tone="outline"
              disabled={!reason || !person}
              busy={action.busy}
              onPress={() =>
                void action.run(async () => {
                  await api.report(person, listing || null, reason, notes);
                  setReported(true);
                })
              }
            />
          </>
        )}
      </Card>
      <Card>
        <Copy kind="sub">Block this person</Copy>
        <Copy>
          Blocking hides discovery results and stops requests and messages
          between you.
        </Copy>
        <Button
          title={confirm ? "Confirm block" : "Block person"}
          tone="danger"
          disabled={!person || action.busy}
          onPress={() => {
            if (!confirm) setConfirm(true);
            else
              void action.run(async () => {
                await api.block(person);
                router.replace("/discover");
              });
          }}
        />
        {confirm && (
          <Button
            title="Cancel"
            tone="plain"
            onPress={() => setConfirm(false)}
          />
        )}
      </Card>
      {!!action.error && <Notice error body={action.error} />}
    </Page>
  );
}
