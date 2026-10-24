package io.octomatica.sfa

import androidx.core.content.FileProvider

/**
 * Content links to files of the messenger in `chat_uploads/` (ADR-0114 p. 3). Its own class:
 * plugins declare providers of their own, and the manifest merger keys them by class.
 */
class ChatFileProvider : FileProvider()
