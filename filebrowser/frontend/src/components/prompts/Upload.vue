<template>
  <div class="card floating batch-upload">
    <div class="card-title">
      <h2>{{ t("prompts.batchTitle") }}</h2>
    </div>
    <div class="card-content">
      <p class="batch-destination">
        {{ t("prompts.batchDestination") }} <strong>{{ destination }}</strong>
      </p>
      <p>{{ t("prompts.batchHelp") }}</p>
      <button
        id="focus-prompt"
        type="button"
        class="button button--block batch-choice"
        @click="choose('photos')"
      >
        <i class="material-icons" aria-hidden="true">photo_library</i>
        {{ t("prompts.batchPhotos") }}
      </button>
      <button
        type="button"
        class="button button--block batch-choice"
        @click="choose('files')"
      >
        <i class="material-icons" aria-hidden="true">insert_drive_file</i>
        {{ t("prompts.batchFiles") }}
      </button>
      <button
        v-if="supportsFolder"
        type="button"
        class="button button--flat button--block batch-choice"
        @click="choose('folder')"
      >
        <i class="material-icons" aria-hidden="true">folder</i>
        {{ t("prompts.batchFolder") }}
      </button>
      <p class="batch-note">{{ t("prompts.batchNote") }}</p>
      <input
        id="batch-photos"
        type="file"
        accept="image/*"
        multiple
        hidden
        @change="uploadInput"
      />
      <input
        id="batch-files"
        type="file"
        multiple
        hidden
        @change="uploadInput"
      />
      <input
        id="batch-folder"
        type="file"
        webkitdirectory
        multiple
        hidden
        @change="uploadInput"
      />
    </div>
    <div class="card-action">
      <button
        type="button"
        class="button button--flat"
        @click="layoutStore.closeHovers()"
      >
        {{ t("buttons.cancel") }}
      </button>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useRoute } from "vue-router";
import { useLayoutStore } from "@/stores/layout";

import * as upload from "@/utils/upload";
import buttons from "@/utils/buttons";

const { t } = useI18n();
const route = useRoute();
const destination = computed(() => {
  const path = route.path.replace(/^\/files/, "") || "/";
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
});
const supportsFolder = "webkitdirectory" in document.createElement("input");

const layoutStore = useLayoutStore();

// TODO: this is a copy of the same function in FileListing.vue
const uploadInput = async (event: Event) => {
  const input = event.currentTarget as HTMLInputElement;
  const files = input.files;
  if (!files || files.length === 0) return;

  const folder_upload = !!files[0].webkitRelativePath;

  const uploadFiles: UploadList = [];
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const fullPath = folder_upload ? file.webkitRelativePath : undefined;
    uploadFiles.push({
      file,
      name: file.name,
      size: file.size,
      isDir: false,
      fullPath,
    });
  }

  input.value = "";

  const path = route.path.endsWith("/") ? route.path : route.path + "/";

  // Checking the destination hits the server, so show it is working rather
  // than leaving the action looking inert until the upload starts.
  buttons.loading("upload");
  const conflict = await upload.checkConflict(uploadFiles, path);

  if (conflict.length > 0) {
    buttons.done("upload");
    layoutStore.showHover({
      prompt: "resolve-conflict",
      props: {
        conflict: conflict,
        isUploadAction: true,
      },
      confirm: (event: Event, result: Array<ConflictingResource>) => {
        event.preventDefault();
        layoutStore.closeHovers();
        for (let i = result.length - 1; i >= 0; i--) {
          const item = result[i];
          if (item.checked.length == 2) {
            continue;
          } else if (item.checked.length == 1 && item.checked[0] == "origin") {
            uploadFiles[item.index].overwrite = true;
          } else {
            uploadFiles.splice(item.index, 1);
          }
        }
        if (uploadFiles.length > 0) {
          upload.handleFiles(uploadFiles, path);
        }
      },
    });

    return;
  }

  upload.handleFiles(uploadFiles, path);
};

const choose = (kind: string) => {
  const input = document.getElementById("batch-" + kind) as HTMLInputElement;
  input.value = "";
  input.click();
};
</script>

<style scoped>
.batch-upload {
  max-width: 32em;
}
.batch-destination {
  overflow-wrap: anywhere;
}
.batch-choice {
  min-height: 52px;
  margin-top: 12px;
}
.batch-choice i {
  vertical-align: middle;
  margin-right: 8px;
}
.batch-note {
  font-size: 0.9em;
  line-height: 1.6;
  opacity: 0.8;
}
</style>
